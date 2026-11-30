import React from 'react';
import {ActivityIndicator,Linking,Pressable,ScrollView,StyleSheet,Switch,Text,TextInput,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {createApi} from './api';
import {useNotificationPreferences} from './useNotificationPreferences';
import {useGiftWatch} from './useGiftWatch';
import {GIFT_ASK_MAX,GIFT_TYPES,giftAllowanceText,giftAskLength,giftWatchSummary} from './giftWatch';
import type {useNativeNotifications} from './nativeNotifications';
import {NativeDisclosure} from './NativeDisclosure';
import {AppVersionLabel} from './AppVersionLabel';
import {iosColors,iosRadius,iosType,minimumTapSize} from './iosTheme';
export function NotificationSettingsScreen({api,apiUrl,userId,runtime,onClose}:{api:ReturnType<typeof createApi>;apiUrl:string;userId:number;runtime:ReturnType<typeof useNativeNotifications>;onClose:()=>void}){
 const p=useNotificationPreferences(api,apiUrl,userId),rows=[['chat','新的商品聊天訊息'],['meetup','面交預約與條件變更'],['sourceReply','代問收到原賣家回覆'],['preview','允許通知顯示訊息預覽']] as const;
 const action=(label:string,run:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={disabled} style={[s.action,disabled&&s.disabled]} onPress={run}><Text style={s.link}>{label}</Text></Pressable>;
 return <ScrollView contentContainerStyle={s.body}><View style={s.header}>{action('返回我的設定',onClose)}<Text style={s.title}>通知設定</Text></View>
 <AppVersionLabel />
 <GiftWatchCard api={api} userId={userId} runtime={runtime}/>
 <View style={s.card}><Text style={s.title}>此裝置的系統通知</Text><Text style={s.text}>系統權限：{runtime.permission==='granted'?'已允許':runtime.permission==='denied'?'未允許':runtime.permission==='undetermined'?'尚未詢問':'尚未確認'}</Text><Text style={s.text}>{runtime.registered?'裝置已完成推播註冊；送達仍取決於系統與網路。':'此裝置推播尚未完成註冊。'}</Text>
 {action('開啟／重新連線裝置通知',()=>void runtime.enable(true),runtime.busy)}{action('前往系統通知設定',()=>void Linking.openSettings(),runtime.busy)}{action('停用此裝置推播',()=>void runtime.disable(),runtime.busy)}{runtime.busy&&<ActivityIndicator/>}
 {!!runtime.issue&&<Text accessibilityRole="alert" style={s.error}>{runtime.issue==='account'?'請以收到通知的帳號登入；不會自動切換帳號。':runtime.issue==='permission'?'系統未允許通知，仍可在App內查看訊息。':runtime.issue==='unavailable'?'通知內容已不可用或無權限；不會開啟其他人的對話。':runtime.issue==='target'?'通知內容暫時無法讀取，可重新查核。':runtime.issue==='token-timeout'?'取得推播權杖逾時，本次重新連線尚未完成。請確認網路後再試，仍可在App內查看訊息。':'裝置通知註冊尚未確認，請稍後重新連線。'}</Text>}
 {action('重試開啟待確認通知',()=>void runtime.retryPending(),runtime.busy)}
 </View>
 <View style={s.card}><Text style={s.title}>交易通知分類</Text><Text style={s.small}>設定會套用到同帳號已註冊的裝置；仍需要各裝置允許系統通知。行銷郵件另行設定。</Text>
 {p.current?rows.map(([key,label])=><Pressable key={key} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{checked:p.current![key],disabled:p.locked}} disabled={p.locked} style={s.row} onPress={()=>void p.update(key,!p.current![key])}><Text style={s.grow}>{label}</Text><Text style={s.link}>{p.current![key]?'開啟':'關閉'}</Text></Pressable>):<Text style={s.text}>尚未取得後台通知偏好。</Text>}
 <Text style={s.small}>預設不顯示聊天內容。開啟預覽後，訊息可能出現在鎖定畫面及推播服務中；照片只會顯示收到照片的提示。系統仍可限制預覽。</Text>
 {!!p.issue&&<Text accessibilityRole="alert" style={s.text}>{p.issue==='confirmed'?'已確認後台目前偏好。':p.issue==='changed'?'另一份操作記錄已有變更，請重新讀取。':p.issue==='cleanup'?'後台已確認，本機恢復記錄待清理。':'通知偏好結果尚未確認；原操作保留，不會自動重送。'}</Text>}
 {!p.ready&&action('重新讀取通知偏好',p.retryRead,p.busy)}
 {p.pending&&<View><Text style={s.text}>有一筆原通知偏好待確認。</Text>{p.result?action('清理已確認記錄',()=>void p.recover('cleanup'),p.busy||!p.ready):<>{action('只查核原回執',()=>void p.recover('read'),p.busy||!p.ready)}<NativeDisclosure title="更多復原選項"><Text style={s.small}>停止只會阻止尚未完成的原操作，不會撤回已套用的偏好。</Text>{action('明確重試原偏好',()=>void p.recover('retry'),p.busy||!p.ready)}{action('停止尚未完成的原操作',()=>void p.recover('abandon'),p.busy||!p.ready)}</NativeDisclosure></>}</View>}
 </View></ScrollView>;
}
// 贈物通知 (giftWatch.ts): followed 贈物專區 kinds, email, 新贈物自動代問; one button saves all of it.
function GiftWatchCard({api,userId,runtime}:{api:ReturnType<typeof createApi>;userId:number;runtime:ReturnType<typeof useNativeNotifications>}){
 const g=useGiftWatch(api,userId),d=g.draft,w=g.watch;
 if(g.reading==='unsupported')return null;
 const toggle=(label:string,detail:string,value:boolean,run:()=>void,disabled=false)=><Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityHint={detail} accessibilityState={{checked:value,disabled}} disabled={disabled} onPress={run} style={[gs.toggle,disabled&&s.disabled]}><View style={s.grow}><Text style={gs.rowTitle}>{label}</Text><Text style={s.small}>{detail}</Text></View><View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"><Switch value={value} disabled={disabled} trackColor={{true:iosColors.success,false:iosColors.separator}} ios_backgroundColor={iosColors.separator}/></View></Pressable>;
 const save=()=>{if(!d||!g.save())return;
  // Following a kind needs this phone's push: ask for the permission in this same tap.
  if(d.types.length&&!runtime.registered)void runtime.enable(true);};
 return <View style={[s.card,gs.card]}><Text style={s.title}>贈物通知</Text><Text style={s.small}>選擇想關注的贈物類型，贈物專區有新的就推播到這支手機。</Text>
 {!d||!w?<View style={gs.status}>{g.reading!=='signed-out'&&<ActivityIndicator/>}<Text accessibilityLiveRegion="polite" style={s.small}>{g.reading==='signed-out'?'請重新登入後再查看贈物通知':g.reading==='rereading'?'正在重新讀取…':'正在讀取贈物通知…'}</Text></View>:<>
 <View style={gs.pills}>{GIFT_TYPES.map(([id,label])=>{const on=d.types.includes(id);return <Pressable key={id} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{checked:on}} onPress={()=>g.update({types:on?d.types.filter(t=>t!==id):[...d.types,id]})} style={[gs.pill,on&&gs.pillOn]}>{on&&<Ionicons name="checkmark" size={17} color={iosColors.tint}/>}<Text style={[gs.pillText,on&&gs.selectedText]}>{label}</Text></Pressable>;})}</View>
 <View style={gs.divider}/>
 {toggle('也寄 Email',w.emailAvailable?'最多每 3 小時一封，寄到已驗證的信箱':'帳號信箱驗證後才能寄送',d.email,()=>g.update({email:!d.email}),!w.emailAvailable)}
 <View style={gs.divider}/>
 {toggle('新贈物自動代問','有新的贈物時，Wishlist AI 立刻用下面這句幫你問贈送者',d.autoAsk,()=>g.update({autoAsk:!d.autoAsk}))}
 {d.autoAsk&&<>
  <Text style={gs.label}>代問內容（會原文轉給贈送者）</Text>
  <TextInput accessibilityLabel="自動代問內容" value={d.askText} onChangeText={askText=>g.update({askText})} multiline maxLength={GIFT_ASK_MAX} placeholder="請問這個還在嗎？我想索取，可以自取，謝謝！" placeholderTextColor={iosColors.secondaryLabel} style={gs.input}/>
  <Text style={gs.counter}>{giftAskLength(d.askText)}／{GIFT_ASK_MAX} 字</Text>
  <Text style={gs.label}>每天最多自動代問</Text>
  <View accessibilityRole="radiogroup" style={gs.segments}>{([1,2,3] as const).map(n=><Pressable key={n} accessibilityRole="radio" accessibilityLabel={`每天最多自動代問 ${n} 件`} accessibilityState={{selected:d.askPerDay===n}} onPress={()=>g.update({askPerDay:n})} style={[gs.segment,d.askPerDay===n&&gs.segmentOn]}><Text style={[gs.pillText,d.askPerDay===n&&gs.selectedText]}>{n} 件</Text></Pressable>)}</View>
  <View style={gs.note}><Text style={gs.noteText}>{giftAllowanceText(w.allowance)}</Text></View>
 </>}
 <Pressable accessibilityRole="button" disabled={g.saving==='sending'} onPress={save} style={({pressed})=>[gs.save,pressed&&{backgroundColor:iosColors.tintPressed},g.saving==='sending'&&s.disabled]}><Text style={gs.saveText}>{g.saving==='sending'?'正在儲存…':'儲存贈物通知'}</Text></Pressable>
 {g.saving==='resending'&&<View style={gs.status}><ActivityIndicator/><Text accessibilityLiveRegion="polite" style={s.small}>正在重新傳送…</Text></View>}
 {!!g.issue&&<Text accessibilityRole="alert" style={s.error}>{g.issue}</Text>}
 {g.saved&&<View accessibilityLiveRegion="polite" style={gs.saved}><Ionicons name="checkmark" size={19} color={iosColors.successText}/><Text style={gs.savedText}>{giftWatchSummary(g.saved)}</Text></View>}
 {g.saved&&g.saved.types.length>0&&!runtime.registered&&!runtime.busy&&<Text style={s.small}>這支手機的推播還沒開啟，可在下方「此裝置的系統通知」開啟後收到贈物通知。</Text>}
 </>}</View>;
}
const gs=StyleSheet.create({card:{padding:20,gap:14},status:{minHeight:44,flexDirection:'row',alignItems:'center',gap:10},pills:{flexDirection:'row',flexWrap:'wrap',gap:10},pill:{minHeight:minimumTapSize,paddingHorizontal:16,flexDirection:'row',alignItems:'center',gap:4,borderRadius:iosRadius.pill,borderWidth:1,borderColor:iosColors.separator,backgroundColor:iosColors.surface},pillOn:{backgroundColor:iosColors.tintSoft,borderColor:iosColors.tintSoft},pillText:{...iosType.callout,color:iosColors.label},selectedText:{color:iosColors.tint,fontWeight:'700'},divider:{height:StyleSheet.hairlineWidth,backgroundColor:iosColors.separator},toggle:{minHeight:60,flexDirection:'row',alignItems:'center',gap:12},rowTitle:{...iosType.headline,color:iosColors.label},label:{...iosType.subheadline,color:iosColors.secondaryLabel},input:{minHeight:88,padding:14,...iosType.body,color:iosColors.label,textAlignVertical:'top',borderRadius:iosRadius.control,borderWidth:1,borderColor:iosColors.separator,backgroundColor:iosColors.surfaceSecondary},counter:{...iosType.footnote,color:iosColors.secondaryLabel,alignSelf:'flex-end',marginTop:-8},segments:{flexDirection:'row',gap:10},segment:{flex:1,minHeight:48,alignItems:'center',justifyContent:'center',borderRadius:iosRadius.control,borderWidth:1,borderColor:iosColors.separator,backgroundColor:iosColors.surface},segmentOn:{backgroundColor:iosColors.tintSoft,borderColor:iosColors.tintSoft},note:{padding:14,borderRadius:iosRadius.control,backgroundColor:iosColors.brandSoft},noteText:{...iosType.subheadline,color:iosColors.brand},save:{minHeight:52,alignItems:'center',justifyContent:'center',padding:12,borderRadius:iosRadius.control,backgroundColor:iosColors.tint},saveText:{...iosType.headline,color:iosColors.white},saved:{flexDirection:'row',alignItems:'flex-start',gap:6},savedText:{flex:1,...iosType.subheadline,fontWeight:'700',color:iosColors.successText}});
const s=StyleSheet.create({body:{padding:16,gap:16,paddingBottom:32},header:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:12},title:{...iosType.title2,color:iosColors.label},card:{padding:16,gap:12,borderRadius:iosRadius.card,backgroundColor:iosColors.surface},text:{...iosType.body,color:iosColors.label},small:{...iosType.subheadline,color:iosColors.secondaryLabel},action:{minHeight:44,paddingVertical:12,justifyContent:'center'},link:{...iosType.body,color:iosColors.tint},row:{minHeight:52,flexDirection:'row',alignItems:'center',gap:12,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:iosColors.separator,paddingVertical:12},grow:{...iosType.body,color:iosColors.label,flex:1},error:{...iosType.subheadline,color:iosColors.danger},disabled:{opacity:0.45}});
