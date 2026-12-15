"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import examples from "./examples.json";
import styles from "./CourseMedia.module.css";

export function exampleFor(slug: string) {
  return Object.hasOwn(examples, slug) ? examples[slug as keyof typeof examples] : undefined;
}

export function CourseCover({ slug }: { slug: string }) {
  const [failed, setFailed] = useState(false);
  const example = exampleFor(slug);
  return <div className={styles.cover} aria-hidden="true">
    {example && !failed && <Image fill unoptimized alt="" src={`/learning/${example.key}.webp`}
      onError={() => setFailed(true)} />}
  </div>;
}

export function CourseExample({ slug }: { slug: string }) {
  const example = exampleFor(slug);
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [notice, setNotice] = useState("");
  async function toggleNarration() {
    const video = player.current;
    if (!video) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    setNotice("");
    try {
      video.muted = false;
      if (video.volume === 0) video.volume = 1;
      await video.play();
    } catch {
      setNotice("Use the video controls or read the transcript below.");
    }
  }
  const [choice, setChoice] = useState<number>();
  const [failed, setFailed] = useState(false);
  if (!example) return <CourseCover slug={slug} />;
  const path = "/learning/" + example.key;
  const correct = choice === example.right;
  return <section className={styles.example} aria-label="Practice scenario">
    <div>
      {failed ? <CourseCover slug={slug} /> :
        <video ref={player} aria-label="Narrated example with music"
          onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)} poster={path + "-poster.webp"}
          src={path + ".mp4"} controls playsInline preload="none" onError={() => setFailed(true)}>
          <track kind="captions" src={path + ".vtt"} srcLang="en" label="English" />
        </video>}
      {!failed && <button type="button" onClick={toggleNarration}>
        {playing ? "Pause video" : "Play with sound · 12 seconds"}
      </button>}
      {notice && <p role="alert">{notice}</p>}
      <details open={failed}>
        <summary>{failed ? "Video unavailable. Read the transcript" : "Read transcript and steps"}</summary>
        <p>{example.narration.join(" ")}</p>
        <ol>{example.steps.map(step => <li key={step}>{step}</li>)}</ol>
      </details>
    </div>
    <div>
      <strong>Try it · Ungraded</strong>
      <h2>{example.question}</h2>
      {example.choices.map((answer, index) =>
        <button type="button" key={answer} aria-pressed={choice === index}
          onClick={() => setChoice(index)}>{answer}</button>)}
      <div role="status">{choice !== undefined &&
        <p key={choice}>{correct ? "That's right! " : "Try again. "}{example.why}</p>}</div>
    </div>
  </section>;
}

type Lesson = { title: string; summary: string; position: number };

export function LessonRecall({ lesson, lessons }: { lesson: Lesson; lessons: Lesson[] }) {
  const [answer, setAnswer] = useState<string>();
  const [revealed, setRevealed] = useState(false);
  const other = lessons.find(item => item.title !== lesson.title && item.summary?.trim()
    && item.summary.trim() !== lesson.summary?.trim());
  if (!lesson.summary?.trim() || !other) return null;
  const choices = lesson.position % 2 ? [other, lesson] : [lesson, other];
  return <details className={styles.recall}>
    <summary>Quick practice · Match the lesson</summary>
    <p>Which lesson fits this goal?</p>
    <strong>{lesson.summary}</strong>
    {choices.map(item => <button key={item.title} type="button" aria-pressed={answer === item.title}
      onClick={() => { setAnswer(item.title); setRevealed(false); }}>{item.title}</button>)}
    <div role="status">{answer && (answer === lesson.title
      ? "You got it. How would you use this in your own life?"
      : "That lesson has a different goal. Try again or check the hint.")}</div>
    {answer && answer !== lesson.title &&
      <button type="button" aria-expanded={revealed} onClick={() => setRevealed(!revealed)}>
        {revealed ? "Hide hint" : "Show hint"}
      </button>}
    {revealed && <p>{other.title} focuses on this goal instead — {other.summary}</p>}
  </details>;
}
