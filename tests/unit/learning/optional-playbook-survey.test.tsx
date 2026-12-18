import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OptionalPlaybookSurvey } from "../../../components/learning/OptionalPlaybookSurvey";

afterEach(cleanup);

describe("optional Playbook survey component", () => {
  it("renders real native labels, optional inputs, and privacy guidance from the versioned grade-school draft", () => {
    render(<OptionalPlaybookSurvey surveyId="grade-school" version={1}
      onSubmit={vi.fn()} onSkip={vi.fn()} />);
    expect(screen.getAllByRole("combobox")).toHaveLength(6);
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByRole("combobox", { name: "What grade are you in?" }).hasAttribute("required")).toBe(false);
    const paragraph = screen.getByRole("textbox", { name: /what else would you like/i });
    expect(paragraph.getAttribute("maxlength")).toBe("1000");
    expect(document.getElementById(paragraph.getAttribute("aria-describedby") ?? "")?.textContent).toContain("leave out names");
    expect(screen.getByRole("button", { name: "Submit survey" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Skip survey" })).toBeTruthy();
  });

  it("skips once without transmitting or including draft answers", () => {
    const submit = vi.fn();
    const skip = vi.fn();
    render(<OptionalPlaybookSurvey surveyId="transition-age-youth" version={1}
      onSubmit={submit} onSkip={skip} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Synthetic draft" } });
    const button = screen.getByRole("button", { name: "Skip survey" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(skip).toHaveBeenCalledExactlyOnceWith();
    expect(submit).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("does not double-submit while pending; exposes an accessible error and retries the same answers", async () => {
    let reject: (reason?: unknown) => void = () => {};
    const pending = new Promise<void>((_, fail) => { reject = fail; });
    const submit = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(undefined);
    const skip = vi.fn();
    render(<OptionalPlaybookSurvey surveyId="grade-school" version={1}
      onSubmit={submit} onSkip={skip} />);
    const form = screen.getByRole("form");
    const choice = screen.getByRole("combobox", { name: "What grade are you in?" }) as HTMLSelectElement;
    const paragraph = screen.getByRole("textbox") as HTMLTextAreaElement;
    fireEvent.change(choice, { target: { value: "choice-1" } });
    fireEvent.change(paragraph, { target: { value: " More examples " } });
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(submit).toHaveBeenCalledExactlyOnceWith({
      surveyId: "grade-school", version: 1,
      answers: { "grade-band": "choice-1", reflection: "More examples" },
    });
    expect((screen.getByRole("button", { name: "Skip survey" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("Submitting");
    await act(async () => reject(new Error("Synthetic connection error")));
    expect(screen.getByRole("alert").textContent).toContain("Your answers are still here");
    expect(choice.value).toBe("choice-1");
    expect(paragraph.value).toBe(" More examples ");
    fireEvent.submit(form);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Thanks"));
    expect(submit.mock.calls[0][0]).toEqual(submit.mock.calls[1][0]);
    expect(skip).not.toHaveBeenCalled();
  });

  it("fails closed on an unknown version and offers skip with no form", () => {
    const skip = vi.fn();
    render(<OptionalPlaybookSurvey surveyId="adults" version={999}
      onSubmit={vi.fn()} onSkip={skip} />);
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Skip survey" }));
    expect(skip).toHaveBeenCalledOnce();
  });
});
