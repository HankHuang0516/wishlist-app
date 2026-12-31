import {ProductInterest} from './ProductInterestView';
import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Image,Pressable,ScrollView,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {ApiError,createApi} from './api';
import {parseStorefront,type Storefront} from './storefrontData';
import {parsePublicListing,type PublicListing} from './listingSearch';
import {parseChatRoom} from './chatData';
import {keepReading,READ_COPY} from './readRetry';
import {ListingEnded,openProblem,useNativeWake} from './steadyRead';
import {useNativeFollowOperation} from './useNativeFollowOperation';
import {SafeAreaModal} from './SafeAreaModal';
import {SellerReportSheet} from './SellerReportSheet';
import {iosColors,iosRadius,iosType} from './iosTheme';
import { chineseTime, groupedNumber } from '../shared/taiwanFormat';
import { ConnectionBanner, connectionNoticeText } from './ConnectionBanner';
// onOpenChat gets the product the chat was started from, so back from that chat can reopen it here (initialSelected).
type Props={api:ReturnType<typeof createApi>;apiUrl:string;userId:number;sellerId:number;onClose:()=>void;onOpenChat:(id:string,from?:PublicListing)=>void;onOpenListing?:(item:PublicListing)=>void;initialSelected?:PublicListing|null};
export function SellerStorefront({api,apiUrl,userId,sellerId,onClose,onOpenChat,onOpenListing,initialSelected}:Props){
 const {width,fontScale}=useWindowDimensions();
 const singleColumn=width<360||fontScale>=1.3;
 const [data,setData]=useState<Storefront|null>(null),[tab,setTab]=useState<'items'|'about'>('items'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[reload,setReload]=useState(0),[confirmBlock,setConfirmBlock]=useState(false),[blockUnknown,setBlockUnknown]=useState(false),[report,setReport]=useState(false),[selected,setSelected]=useState<PublicListing|null>(null);
 useEffect(()=>{if(initialSelected)setSelected(initialSelected);},[initialSelected]);
 const epoch=useRef(0),lock=useRef<object|null>(null);
 const follow=useNativeFollowOperation(api,apiUrl,userId,state=>{if(state.targetUserId===sellerId)setData(d=>{const next=d?{...d,isFollowing:state.isFollowing}:null;dataRef.current=next;return next;});});
 const wake=useNativeWake(true);
 const dataRef=useRef<Storefront|null>(null),stopMore=useRef<(()=>void)|null>(null);
 // Stays with the shop until the connection is back; what is shown stays. A shop that is not there (404) is
 // not retried, is never called a taken-down product, and says the shop itself is no longer public or the
 // link is invalid (board card 1470). 401/429 keep the server's own words and are not retried.
 useEffect(()=>{const g=++epoch.current;setBusy(true);setError('');const mine=()=>epoch.current===g;
  const stop=keepReading(async get=>parseStorefront(await get(signal=>api('/users/'+sellerId+'/storefront',{signal})),sellerId,apiUrl,__DEV__),{
   done:p=>{if(mine()){dataRef.current=p;setData(p);setBlockUnknown(false);setError('');setBusy(false);}},
   failed:e=>{if(mine()){setBusy(false);setError(e instanceof ApiError&&e.status===404?READ_COPY.shopGone[0]:e instanceof ApiError&&(e.status===401||e.status===429)?e.message:'賣場暫時無法讀取，請重新讀取。');}},
   trouble:()=>{if(mine()){setBusy(false);setError(READ_COPY.reconnecting[0]);}},
   down:()=>{if(mine()){setBusy(false);setError(dataRef.current?READ_COPY.kept[0]:READ_COPY.fresh[0]);}},
  },wake);
  return()=>{epoch.current++;stop();};},[sellerId,api,apiUrl,reload,wake]);
 useEffect(()=>()=>{stopMore.current?.();stopMore.current=null;},[sellerId,reload]);
 function more(){if(lock.current||!data?.nextCursor)return;stopMore.current?.();stopMore.current=null;const g=epoch.current,cursor=data.nextCursor,own={};lock.current=own;setBusy(true);setError('');
  const mine=()=>g===epoch.current,unlock=()=>{if(lock.current===own){lock.current=null;if(mine())setBusy(false);}};
  stopMore.current=keepReading(async get=>parseStorefront(await get(signal=>api('/users/'+sellerId+'/storefront?cursor='+cursor,{signal})),sellerId,apiUrl,__DEV__),{
   done:p=>{unlock();if(mine()){setData(d=>{const next=d?{...p,items:[...new Map([...d.items,...p.items].map(i=>[i.id,i])).values()]}:p;dataRef.current=next;return next;});setError('');}},
   failed:e=>{unlock();if(mine())setError(e instanceof ApiError&&e.status===404?READ_COPY.shopGone[0]:e instanceof ApiError&&(e.status===401||e.status===429)?e.message:'更多商品暫時無法讀取；已載入資料保留。');},
   trouble:()=>{unlock();if(mine())setError(READ_COPY.reconnecting[0]);},
   down:()=>{unlock();if(mine())setError(READ_COPY.kept[0]);},
  },wake);}
 async function block(){if(lock.current||!data)return;stopMore.current?.();stopMore.current=null;const g=epoch.current,own={};lock.current=own;setBusy(true);setConfirmBlock(false);try{await api('/chat/blocks/'+sellerId,{method:data.blockedByMe?'DELETE':'POST',body:'{}'});if(g===epoch.current)setReload(n=>n+1);}catch{if(g===epoch.current){setBlockUnknown(true);setError('封鎖結果尚未確認，請重新讀取；不會自動重送。');}}finally{if(lock.current===own){lock.current=null;if(g===epoch.current)setBusy(false);}}}
 // Stays with the tapped product until the connection is back; another tap, an update of the shop or leaving takes its place.
 const stopOpen=useRef<(()=>void)|null>(null);
 const dropOpening=()=>{stopOpen.current?.();stopOpen.current=null;};
 useEffect(()=>dropOpening,[sellerId,reload]);
 useEffect(()=>{if(report)dropOpening();},[report]);
 function openItem(item:PublicListing){
  if(lock.current)return;dropOpening();const own={};lock.current=own;setBusy(true);setError('');
  const unlock=()=>{if(lock.current===own){lock.current=null;setBusy(false);}};
  stopOpen.current=keepReading(async get=>{const p=parsePublicListing(await get(signal=>api('/listings/'+item.id,{signal})),apiUrl,__DEV__);if(p.id!==item.id)throw Error('Other product');if(Date.parse(p.expiresAt)<=Date.now())throw new ListingEnded();return p;},{
   done:p=>{unlock();setError('');if(onOpenListing)onOpenListing(p);else setSelected(p);},
   failed:e=>{unlock();setError(openProblem(e));},trouble:()=>{unlock();setError(READ_COPY.reconnecting[0]);},down:()=>{unlock();setError(READ_COPY.kept[0]);},
  },wake);
 }
 async function contact(){if(lock.current||!selected)return;const g=epoch.current,own={};lock.current=own;setBusy(true);try{const room=parseChatRoom(await api('/chat/conversations',{method:'POST',body:JSON.stringify({listingId:selected.id})}),userId);if(room.listingId!==selected.id||room.sellerUserId!==sellerId||room.buyerUserId!==userId||room.archived)throw Error();if(g===epoch.current)onOpenChat(room.id,selected);}catch{if(g===epoch.current)setError('無法建立聊天，請重新核對商品及封鎖狀態。');}finally{if(lock.current===own){lock.current=null;if(g===epoch.current)setBusy(false);}}}
 const name=data?.seller.name||'用戶',joined=data?chineseTime(data.seller.joinedAt,'yearMonth'):'';
 const action=(text:string,run:()=>void,disabled=false,danger=false)=><Pressable accessibilityRole="button" style={[s.action,disabled&&s.disabled]} disabled={disabled} onPress={run}><Text style={[s.link,danger&&s.danger]}>{text}</Text></Pressable>;
 return <View style={s.screen}><View style={s.header}>{action('返回',onClose)}<Text style={s.headerTitle}>{name}的賣場</Text>{action('更新',()=>setReload(n=>n+1),busy)}</View>
 {/* Above the scrolled part: a product far down the shop is tapped there. Connection trouble floats at the bottom instead. */}{!!error&&!connectionNoticeText(error)&&<Text accessibilityRole="alert" style={[s.error,s.errorRow]}>{error}</Text>}
 <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">{busy&&<ActivityIndicator/>}
 {data&&<><View style={[s.card,s.row]}><View style={s.avatar}>{data.seller.avatarUrl?<Image source={{uri:data.seller.avatarUrl}} style={s.avatarPhoto} accessibilityLabel={name+'的公開頭像'}/>:<Text style={s.title}>{name.slice(0,1)}</Text>}</View><View style={s.grow}><Text style={s.title}>{name}</Text><Text style={s.small}>{joined}加入</Text><Text style={s.badge}>{data.seller.emailVerified?'電子郵件已驗證':'電子郵件尚未驗證'}</Text></View>{sellerId!==userId&&action(data.isFollowing?'取消追蹤':'追蹤',()=>void follow.change(sellerId,!data.isFollowing),follow.locked||data.blockedByMe||data.blockedByOther||blockUnknown)}</View>
 {(follow.loading||follow.busy)&&<ActivityIndicator/>}{!!follow.notice&&<Text style={s.small}>{follow.notice==='unchanged'?'追蹤狀態已是所選設定。':follow.notice==='cleaned'?'原追蹤操作記錄已清理。':'追蹤操作尚需查核，請使用原回執確認。'}</Text>}
 {follow.pending&&<View style={s.card}>{follow.result?<><Text style={s.text}>原操作結果：{({APPLIED:'已套用',CONFLICT:'目前版本已變更',LIMIT:'已達追蹤上限',UNAVAILABLE:'對象已不可用',ABANDONED:'已停止尚未完成的原操作'} as const)[follow.result.state]}</Text>{action('清理已確認的原操作',()=>void follow.recover('cleanup'),follow.busy)}</>:<><Text style={s.text}>原追蹤結果尚未確認，不會自動重送。</Text>{action('只查核原追蹤回執',()=>void follow.recover('read'),follow.busy)}{action('明確重試原追蹤操作',()=>void follow.recover('retry'),follow.busy)}{action('停止尚未完成的原追蹤操作',()=>follow.setDiscardConfirm(true),follow.busy)}</>}{follow.discardConfirm&&<><Text style={s.small}>停止不會撤回已完成的追蹤變更。</Text>{action('確認停止原操作',()=>void follow.recover('abandon'),follow.busy)}{action('保留原操作',()=>follow.setDiscardConfirm(false),follow.busy)}</>}</View>}
 {follow.storageError&&action('重新讀取追蹤恢復記錄',follow.retryRead,follow.busy)}
 <View style={s.info}><Text style={s.small}>驗證電子郵件不代表身分認證或交易保證。</Text></View>{(data.blockedByMe||data.blockedByOther)&&<Text style={s.text}>雙方之間已封鎖，無法開始新聊天或傳送訊息。</Text>}
 <View accessibilityRole="tablist" style={s.tabs}>{(['items','about'] as const).map(t=><Pressable key={t} accessibilityRole="tab" accessibilityState={{selected:tab===t}} style={[s.tab,tab===t&&s.tabActive]} onPress={()=>setTab(t)}><Text style={[s.text,tab===t&&s.white]}>{t==='items'?'販售中':'關於'}</Text></Pressable>)}</View>
 {tab==='items'?<><View style={s.grid}>{data.items.map(item=><Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.title+'，NT$'+item.price} disabled={busy} style={[s.item,singleColumn&&{width:"100%"}]} onPress={()=>openItem(item)}>{item.media[0]?<Image source={{uri:item.media[0].thumbnailUrl}} style={s.itemPhoto} accessibilityLabel={item.title}/>:<View style={s.itemPhoto}><Text style={s.small}>照片未提供</Text></View>}<View style={s.itemBody}><Text style={s.itemTitle}>{item.title}</Text><Text style={s.price}>NT${groupedNumber(item.price)}</Text><Text style={s.small}>{item.location.county} {item.location.district}</Text>{item.media[0]?.capturePurpose==='AI_MARKETING'&&<Text style={s.small}>AI行銷示意圖</Text>}<ProductInterest kind="listing" id={item.id} compact readOnly/>{item.status==='RESERVED'&&<Text style={s.small}>已保留</Text>}</View></Pressable>)}</View>{!data.items.length&&<View style={s.card}><Text style={s.title}>目前沒有販售中的商品</Text><Text style={s.small}>可能已售出、到期或尚未刊登。</Text></View>}{data.nextCursor&&action('載入更多商品',()=>void more(),busy)}</>:<><View style={s.card}><Text style={s.title}>公開資訊</Text><Text style={s.text}>會員加入：{joined}</Text><Text style={s.text}>電子郵件：{data.seller.emailVerified?'已驗證':'尚未驗證'}</Text></View><View style={s.card}><Text style={s.title}>交易前提醒</Text><Text style={s.text}>請在商品頁確認各商品的面交或寄送方式，於聊天確認實際狀況與交易細節，面交請選擇公開場所。</Text><Text style={s.small}>尚未提供交易評價功能。</Text></View>{sellerId!==userId&&<View style={s.card}>{action('檢舉此賣家',()=>setReport(true),busy,true)}{action(data.blockedByMe?'解除封鎖':'封鎖此用戶',()=>setConfirmBlock(true),busy||blockUnknown,true)}</View>}</>}
 </>}
 </ScrollView>
 <ConnectionBanner text={connectionNoticeText(error)}/>
 <SafeAreaModal visible={report} animationType="slide" onRequestClose={()=>setReport(false)} contentStyle={s.screen}><SellerReportSheet api={api} apiUrl={apiUrl} userId={userId} sellerId={sellerId} onClose={()=>setReport(false)}/></SafeAreaModal>
 <SafeAreaModal visible={confirmBlock} onRequestClose={()=>setConfirmBlock(false)} contentStyle={s.screen}><View style={s.body}><Text style={s.title}>確認封鎖設定</Text><Text style={s.text}>封鎖會停止雙方的新聊天與新訊息，既有歷史仍可查看。</Text>{action('確認變更',()=>void block(),busy,true)}{action('取消',()=>setConfirmBlock(false),busy)}</View></SafeAreaModal>
 <SafeAreaModal visible={!!selected} animationType="slide" onRequestClose={()=>setSelected(null)} contentStyle={s.screen}><ScrollView contentContainerStyle={s.body}>{action('返回賣場',()=>setSelected(null),busy)}{selected&&<><Text style={s.title}>{selected.title}</Text><Text style={s.price}>NT${groupedNumber(selected.price)}</Text><ProductInterest kind="listing" id={selected.id} readOnly={sellerId===userId}/><ScrollView horizontal>{selected.media.map(p=><View key={p.id}><Image source={{uri:p.imageUrl}} style={s.detailPhoto} resizeMode="contain" accessibilityLabel={selected.title}/>{p.capturePurpose==='AI_MARKETING'&&<Text style={s.small}>AI行銷示意圖</Text>}</View>)}</ScrollView><Text style={s.text}>{selected.description}</Text><Text style={s.text}>{selected.location.county} {selected.location.district} · 約略位置</Text><Text style={s.small}>地圖位置已模糊化約2公里，不是面交地址。</Text><Text style={s.text}>{selected.deliveryMethods.map(m=>m==='MEETUP'?'面交':'寄送').join('／')}</Text>{sellerId!==userId&&action('聯絡賣家',()=>void contact(),busy||data?.blockedByMe||data?.blockedByOther)}</>}</ScrollView></SafeAreaModal>
 </View>;
}
const s=StyleSheet.create({screen:{flex:1,backgroundColor:iosColors.background},header:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',padding:8},headerTitle:{...iosType.headline,color:iosColors.label,flex:1},body:{padding:16,gap:16,paddingBottom:32},card:{padding:16,gap:12,borderRadius:iosRadius.card,backgroundColor:iosColors.surface},row:{flexDirection:'row',flexWrap:'wrap',alignItems:'center'},grow:{flex:1,minWidth:100,gap:4},avatar:{width:64,height:64,borderRadius:32,backgroundColor:iosColors.surfaceSecondary,alignItems:'center',justifyContent:'center',overflow:'hidden'},avatarPhoto:{width:64,height:64},title:{...iosType.title2,color:iosColors.label},text:{...iosType.body,color:iosColors.label},small:{...iosType.subheadline,color:iosColors.secondaryLabel},badge:{...iosType.subheadline,color:iosColors.tint},action:{minHeight:44,padding:12,justifyContent:'center'},link:{...iosType.body,color:iosColors.tint},danger:{color:iosColors.danger},disabled:{opacity:0.45},errorRow:{marginHorizontal:16,marginVertical:8},error:{...iosType.body,color:iosColors.danger},info:{padding:12,backgroundColor:iosColors.tintSoft,borderRadius:12},tabs:{flexDirection:'row',backgroundColor:iosColors.surfaceSecondary,borderRadius:12,padding:3},tab:{flex:1,minHeight:44,padding:10,alignItems:'center',justifyContent:'center',borderRadius:10},tabActive:{backgroundColor:iosColors.tint},white:{color:iosColors.white},grid:{flexDirection:'row',flexWrap:'wrap',gap:12},item:{width:'48%',borderRadius:16,overflow:'hidden',backgroundColor:iosColors.surface},itemPhoto:{width:'100%',aspectRatio:1,backgroundColor:iosColors.surfaceSecondary},itemBody:{padding:10,gap:4},itemTitle:{...iosType.headline,color:iosColors.label},price:{...iosType.title2,color:iosColors.tint},detailPhoto:{width:280,height:280,borderRadius:16}});
