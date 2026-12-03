// @vitest-environment jsdom
import React from 'react';
import {cleanup,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';

// 方案卡 (BillingBalance) with React Native drawn as plain DOM.
vi.mock('react-native',()=>({
 StyleSheet:{create:(styles:unknown)=>styles,hairlineWidth:1},ActivityIndicator:()=><span>Loading</span>,ScrollView:({children}:any)=><div>{children}</div>,
 View:({children,accessibilityRole}:any)=><div role={accessibilityRole}>{children}</div>,Text:({children}:any)=><span>{children}</span>,
 Pressable:({children,onPress}:any)=><button type="button" onClick={onPress}>{children}</button>,
}));
vi.mock('@expo/vector-icons',()=>({Ionicons:()=>null,FontAwesome6:()=>null}));
const {BillingBalance}=await import('../BillingViews');
const benefits=(premium:boolean)=>({inquiry:{premium,freeWeeklyLimit:3,freeUsedThisWeek:0,freeRemaining:3,resetsAt:'2026-12-07T16:00:00.000Z',timeZone:'Asia/Taipei'}}) as any;
afterEach(()=>{cleanup();});

it('尊榮版 shows its own benefits, without the free weekly count, bar or Monday reset',()=>{
 render(<BillingBalance benefits={benefits(true)} credits={0}/>);
 expect(screen.getByText('尊榮方案')).toBeTruthy();expect(screen.getByText('尊榮代問權益已啟用')).toBeTruthy();
 expect(screen.getByText('代問不限次數，行銷小助手每月 100 次。')).toBeTruthy();
 expect(screen.queryByText(/本週免費代問|每週一台灣時間/)).toBeNull();expect(screen.queryByRole('progressbar')).toBeNull();
});
it('免費方案 keeps the weekly count, bar and Monday reset',()=>{
 render(<BillingBalance benefits={benefits(false)} credits={0}/>);
 expect(screen.getByText('免費方案')).toBeTruthy();expect(screen.getByText('本週免費代問剩 3／3 次')).toBeTruthy();
 expect(screen.getByText('每週一台灣時間 00:00 重置，不累積。')).toBeTruthy();expect(screen.getByRole('progressbar')).toBeTruthy();
});
