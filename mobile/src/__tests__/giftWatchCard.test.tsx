// @vitest-environment jsdom
import React from 'react';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';

// The real 通知設定 screen and its 贈物通知 card (real useGiftWatch), with React Native drawn as plain DOM.
vi.mock('react-native',()=>({
 StyleSheet:{create:(styles:unknown)=>styles,hairlineWidth:1},Linking:{openSettings:vi.fn(async()=>{})},
 ActivityIndicator:()=><span>Loading</span>,ScrollView:({children}:any)=><div>{children}</div>,
 View:({children,accessibilityRole}:any)=><div data-role={accessibilityRole}>{children}</div>,
 Text:({children,accessibilityRole}:any)=><span role={accessibilityRole==='alert'?'alert':undefined}>{children}</span>,
 Switch:({value}:any)=><input type="checkbox" readOnly checked={value} aria-hidden="true"/>,
 Pressable:({children,onPress,disabled,accessibilityLabel,accessibilityHint,accessibilityRole,accessibilityState}:any)=><button type="button"
  role={['switch','checkbox','radio'].includes(accessibilityRole)?accessibilityRole:undefined} aria-label={accessibilityLabel} aria-description={accessibilityHint}
  aria-checked={accessibilityRole==='switch'||accessibilityRole==='checkbox'?!!accessibilityState?.checked:accessibilityRole==='radio'?!!accessibilityState?.selected:undefined}
  disabled={disabled} onClick={onPress}>{children}</button>,
}));
vi.mock('@expo/vector-icons',()=>({Ionicons:()=>null}));
vi.mock('../AppVersionLabel',()=>({AppVersionLabel:()=><span>版本 2.0.25</span>}));
vi.mock('../useNotificationPreferences',()=>({useNotificationPreferences:()=>({current:null,locked:false,update:vi.fn(),issue:'',ready:true,retryRead:vi.fn(),busy:false,pending:false,result:null,recover:vi.fn()})}));
const {NotificationSettingsScreen}=await import('../NotificationSettingsScreen');

const DESCRIPTION='有新的贈物時，由 Wishlist 統一幫你向贈送者表示想索取，不用自己寫；不限次數，也不用代問額度。多人想要時，贈送者答應後抽籤選一位';
const answer=(changes:Record<string,unknown>={})=>({types:['home'],email:false,emailAvailable:true,pushDevices:1,updatedAt:null,autoAsk:true,...changes});
const runtime={permission:'granted',registered:true,busy:false,issue:null,enable:vi.fn(async()=>{}),disable:vi.fn(async()=>{}),retryPending:vi.fn(async()=>{})};
function setup(){
 const calls:Array<[string,{method?:string;body?:string}|undefined]>=[];
 const api=vi.fn(async(path:string,options?:{method?:string;body?:string})=>{calls.push([path,options]);return options?.method==='PUT'?answer(JSON.parse(options.body!)):answer();});
 render(<NotificationSettingsScreen api={api as any} apiUrl="https://wishlist.example" userId={42} runtime={runtime as any} onClose={()=>{}}/>);
 return {calls};
}
afterEach(()=>{cleanup();});

describe('贈物通知 card: auto-ask is unlimited and uses no 代問額度',()=>{
 it('describes auto-ask as unlimited without a per-day choice or a quota note, and leaves no gap where they were',async()=>{
  setup();const auto=await screen.findByRole('switch',{name:'新贈物自動代問'});
  expect(auto.getAttribute('aria-checked')).toBe('true');
  expect(screen.getByText(DESCRIPTION)).toBeTruthy();expect(auto.getAttribute('aria-description')).toBe(DESCRIPTION);
  expect(screen.queryByText(/每天最多/)).toBeNull();expect(screen.queryAllByRole('radio')).toHaveLength(0);expect(document.querySelector('[data-role="radiogroup"]')).toBeNull();
  expect(screen.queryByText(/本週還有|用掉 1 次代問額度|額度用完|尊榮版不限次數/)).toBeNull();expect(screen.queryByText(/\d+ 件/)).toBeNull();
  // The save button comes straight after the auto-ask switch, on and off alike.
  const save=screen.getByRole('button',{name:'儲存贈物通知'});expect(auto.nextElementSibling).toBe(save);
  fireEvent.click(auto);expect(auto.getAttribute('aria-checked')).toBe('false');expect(auto.nextElementSibling).toBe(save);expect(screen.queryByText(/每天最多/)).toBeNull();
 });
 it('saves exactly types, email and autoAsk to ?v=2 and sums it up without a per-day number',async()=>{
  const {calls}=setup();await screen.findByRole('switch',{name:'新贈物自動代問'});
  fireEvent.click(screen.getByRole('checkbox',{name:'親子育兒'}));
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'儲存贈物通知'}));});
  await waitFor(()=>expect(screen.getByText('已關注 家具家居、親子育兒 · 自動代問')).toBeTruthy());
  expect(calls[0][0]).toBe('/notifications/gift-watch?v=2');
  const put=calls.find(([,options])=>options?.method==='PUT')!;expect(put[0]).toBe('/notifications/gift-watch?v=2');
  expect(JSON.parse(put[1]!.body!)).toEqual({types:['home','kids'],email:false,autoAsk:true});
 });
});
