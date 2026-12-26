// @vitest-environment jsdom
import { fireEvent,render,screen,waitFor,cleanup } from '@testing-library/react';
import { afterEach,describe,it,expect,vi } from 'vitest';
import CommunityVettingJourney from '@/components/trust/CommunityVettingJourney';
import {COMMUNITY_POLICY_VERSION} from '@/lib/trust/communityStandards';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe('modular community acknowledgement',()=>{
 it('requires all modules and explicit consent; only unlocks after the server records it',async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({accountId:'maple',version:COMMUNITY_POLICY_VERSION,accepted:false,acceptedAt:null})}).mockResolvedValueOnce({ok:true,json:async()=>({accountId:'maple',version:COMMUNITY_POLICY_VERSION,accepted:true,acceptedAt:'2026-12-23T10:15:00Z'})});vi.stubGlobal('fetch',fetcher);const accepted=vi.fn();
  render(<CommunityVettingJourney onAccepted={accepted}/>);
  await waitFor(()=>expect((screen.getByRole('button',{name:'Continue'}) as HTMLButtonElement).disabled).toBe(false));
  for(let step=0;step<3;step++)fireEvent.click(screen.getByRole('button',{name:'Continue'}));
  expect((screen.getByRole('button',{name:'Agree and continue to verification'}) as HTMLButtonElement).disabled).toBe(true);
  expect(accepted).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Agree and continue to verification'}));
  await waitFor(()=>expect(accepted).toHaveBeenCalledOnce());
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({accountId:'maple',version:COMMUNITY_POLICY_VERSION,acknowledged:true});
  expect(screen.getByRole('region',{name:'Community standards acknowledged'})).toBeTruthy();
 });
 it('keeps access locked when recording acknowledgement fails',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({accountId:'maple',version:COMMUNITY_POLICY_VERSION,accepted:false,acceptedAt:null})}).mockResolvedValueOnce({ok:false,json:async()=>({error:'Try again'})}));const accepted=vi.fn();render(<CommunityVettingJourney onAccepted={accepted}/>);
  await waitFor(()=>expect((screen.getByRole('button',{name:'Continue'}) as HTMLButtonElement).disabled).toBe(false));
  for(let step=0;step<3;step++)fireEvent.click(screen.getByRole('button',{name:'Continue'}));fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Agree and continue to verification'}));
  await waitFor(()=>expect(screen.getByRole('alert').textContent).toMatch(/check status/i));expect(accepted).not.toHaveBeenCalled();
 });
});

const pending={accountId:"maple",version:COMMUNITY_POLICY_VERSION,accepted:false,acceptedAt:null};
const confirmed={...pending,accepted:true,acceptedAt:"2026-12-23T10:15:00Z"};
const reply=(value:unknown)=>({ok:true,json:async()=>value});
it.each([pending,{...confirmed,version:"retired"},{...confirmed,accountId:"pine"},
  {...confirmed,acceptedAt:null},{...confirmed,accepted:"true"}])("checks status without reposting after uncertain reply %#",async body=>{
  const fetcher=vi.fn().mockResolvedValueOnce(reply(pending)).mockResolvedValueOnce(reply(body)).mockResolvedValueOnce(reply(confirmed));
  vi.stubGlobal("fetch",fetcher);
  const accepted=vi.fn();
  render(<CommunityVettingJourney onAccepted={accepted}/>);
  await waitFor(()=>expect((screen.getByRole("button",{name:"Continue"}) as HTMLButtonElement).disabled).toBe(false));
  for(let i=0;i<3;i++) fireEvent.click(screen.getByRole("button",{name:"Continue"}));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button",{name:"Agree and continue to verification"}));
  await screen.findByRole("alert");
  expect(accepted).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Check status"}));
  await waitFor(()=>expect(accepted).toHaveBeenCalledOnce());
  expect(fetcher.mock.calls.filter(([,options])=>options?.method==="POST")).toHaveLength(1);
});
it("keeps an outdated policy receipt locked",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(reply({...confirmed,version:"retired"})));
  const accepted=vi.fn();
  render(<CommunityVettingJourney onAccepted={accepted}/>);
  await screen.findByRole("alert");
  expect(accepted).not.toHaveBeenCalled();
});

it("does not import another account's acknowledgement during recovery", async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(reply(pending))
    .mockRejectedValueOnce(new Error("private detail"))
    .mockResolvedValueOnce(reply({...confirmed,accountId:"pine"}));
  vi.stubGlobal("fetch",fetcher);
  const accepted=vi.fn();
  render(<CommunityVettingJourney onAccepted={accepted}/>);
  await waitFor(()=>expect((screen.getByRole("button",{name:"Continue"}) as HTMLButtonElement).disabled).toBe(false));
  for(let i=0;i<3;i++) fireEvent.click(screen.getByRole("button",{name:"Continue"}));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button",{name:"Agree and continue to verification"}));
  expect((await screen.findByRole("alert")).textContent).not.toContain("private detail");
  fireEvent.click(screen.getByRole("button",{name:"Check status"}));
  await screen.findByText(/account changed/i);
  expect(accepted).not.toHaveBeenCalled();
  expect(fetcher.mock.calls.filter(([,options])=>options?.method==="POST")).toHaveLength(1);
});
