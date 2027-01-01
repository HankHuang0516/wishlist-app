import React,{createContext,useContext,useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {Modal,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {Ionicons} from '@expo/vector-icons';
import {StatusBar,setStatusBarStyle} from 'expo-status-bar';
import * as Crypto from 'expo-crypto';
import {createApi} from './api';
import {ProductWishController,type WishProduct,type SavedProductWish} from './productWishes';
import {pendingRequestKey,privatePendingStore} from './nativePendingStore';
import {iosColors,iosType} from './iosTheme';
const Context=createContext<ProductWishController|null>(null);
const GuestChoiceContext=createContext<(()=>void)|null>(null);
type Choice={product:WishProduct;saved?:SavedProductWish}|null;
// What the result line and the list chooser need. They are drawn by the provider under the screen it wraps, or,
// while a product's own page is open over that screen, by the page itself (NativeProductWishHost).
const UiContext=createContext<{controller:ProductWishController;choice:Choice;selected:number|null;setSelected:(id:number|null)=>void;close:()=>void;waitSeconds:number;host:(change:number)=>void}|null>(null);
export function NativeProductWishProvider(props:{api:ReturnType<typeof createApi>;apiUrl:string;userId:number|null;children:React.ReactNode;onRequireLogin?:()=>void}){
 if(props.userId===null)return <GuestChoiceContext.Provider value={props.onRequireLogin??null}>{props.children}</GuestChoiceContext.Provider>;
 return <AuthenticatedProductWishProvider {...props} userId={props.userId}/>;
}
function AuthenticatedProductWishProvider({api,apiUrl,userId,children}:{api:ReturnType<typeof createApi>;apiUrl:string;userId:number;children:React.ReactNode}){
 const controller=useMemo(()=>{let key:Promise<string>|null=null;const scope=()=>key??=pendingRequestKey(apiUrl,userId,'product-wish.pending');return new ProductWishController(api,{get:async()=>privatePendingStore.get(await scope()),save:async raw=>privatePendingStore.save(await scope(),raw),clear:async raw=>privatePendingStore.clear(await scope(),raw)},Crypto.randomUUID);},[api,apiUrl,userId]);
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const [choice,setChoice]=useState<Choice>(null),[selected,setSelected]=useState<number|null>(null),[clock,setClock]=useState(Date.now()),[hosts,setHosts]=useState(0);
 const host=useRef((change:number)=>setHosts(count=>count+change)).current;
 const waitSeconds=Math.max(0,Math.ceil((state.retryAt-clock)/1000));
 useEffect(()=>{if(!state.retryAt)return;setClock(Date.now());const timer=setInterval(()=>{const now=Date.now();setClock(now);if(now>=state.retryAt)clearInterval(timer);},1000);return()=>clearInterval(timer);},[state.retryAt]);
 useEffect(()=>{setChoice(null);setSelected(null);void controller.start();return()=>controller.destroy();},[controller]);
 return <Context.Provider value={controller}><ChoiceContext.Provider value={(product,saved)=>{setSelected(saved?.wishlistId??null);setChoice({product,saved});}}><UiContext.Provider value={{controller,choice,selected,setSelected,close:()=>setChoice(null),waitSeconds,host}}><View style={{flex:1}}>{children}{hosts===0&&<WishStatus/>}</View>{hosts===0&&<WishChooser/>}</UiContext.Provider></ChoiceContext.Provider></Context.Provider>;
}
function WishStatus(){
 const ui=useContext(UiContext)!,{controller,waitSeconds}=ui,state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 if(!(state.issue||state.notice||state.pending))return null;
 return <View style={s.status}><Text accessibilityLiveRegion="polite" style={s.text}>{state.issue||state.notice}</Text>{state.pending?<View style={s.row}><Pressable disabled={state.busy} style={s.control} onPress={()=>void controller.check()}><Text style={s.link}>查核願望操作</Text></Pressable><Pressable disabled={state.busy||waitSeconds>0} style={s.control} onPress={()=>void controller.retry()}><Text style={s.link}>{waitSeconds?`請等候 ${waitSeconds} 秒`:'重試原操作'}</Text></Pressable></View>:state.issue?<Pressable disabled={state.busy} style={s.control} onPress={()=>void controller.start()}><Text style={s.link}>重新核對願望清單</Text></Pressable>:null}</View>;
}
function WishChooser(){
 const ui=useContext(UiContext)!,{controller,choice,selected,setSelected,close}=ui,state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 // This translucent sheet is its own native window on Android, so the root
 // dark StatusBar does not reach it and the system falls back to light icons
 // over the grey backdrop. Re-apply dark icons inside the window, and again
 // once it is shown: styling sent before the window is registered never
 // lands. Layout and backdrop are unchanged; iOS already shows dark icons.
 const handleShow=()=>{setStatusBarStyle('dark');requestAnimationFrame(()=>setStatusBarStyle('dark'));};
 return <Modal transparent presentationStyle="overFullScreen" visible={!!choice} animationType="slide" onRequestClose={close} onShow={handleShow}><StatusBar style="dark"/><SafeAreaProvider><SafeAreaView edges={['top','left','right']} style={s.sheetBackdrop}><SafeAreaView edges={['bottom']} style={s.sheet}><View style={s.header}><Text style={s.title}>{choice?.saved?'從願望清單移除':'加入願望清單'}</Text><Pressable style={s.control} accessibilityRole="button" accessibilityLabel="關閉願望選擇" onPress={close}><Text style={s.link}>關閉</Text></Pressable></View><ScrollView contentContainerStyle={s.content}><Text style={s.text}>{choice?.product.title}</Text>{state.lists.map(list=>{const disabled=!!choice?.saved?choice.saved.wishlistId!==list.id:list.remaining===0;return <Pressable key={list.id} accessibilityRole="radio" accessibilityLabel={list.title} accessibilityHint={`${list.isPublic?'公開清單':'私人清單'}${disabled?'，'+(choice?.saved?'未加入此清單':'已滿'):''}`} accessibilityState={{checked:selected===list.id,disabled}} disabled={disabled} style={[s.option,selected===list.id&&s.selected,disabled&&{opacity:.5}]} onPress={()=>setSelected(list.id)}><Ionicons name={selected===list.id?'radio-button-on':'radio-button-off'} size={24} color={iosColors.tint}/><View style={{flex:1}}><Text style={s.text}>{list.title}</Text><Text style={s.small}>{list.isPublic?'公開清單':'私人清單'}{disabled?' · '+(choice?.saved?'未加入此清單':'已滿'):''}</Text></View></Pressable>;})}{!state.lists.length&&<Text style={s.text}>請先到「願望」建立清單，再加入商品。</Text>}<Pressable accessibilityRole="button" disabled={!selected||state.busy} style={[s.confirm,(!selected||state.busy)&&{opacity:.5}]} onPress={()=>{if(!choice||!selected)return;const operation=controller.operation(choice.product,selected,choice.saved);close();void controller.submit(operation);}}><Text style={s.confirmText}>{choice?.saved?'確認移除':'確認加入'}</Text></Pressable></ScrollView></SafeAreaView></SafeAreaView></SafeAreaProvider></Modal>;
}
/** A product's own page is a sheet over the screen the provider wraps, so what the provider draws under that screen
 * is hidden behind it, and iOS shows a second sheet only from inside the first. The page mounts this instead: while
 * it is open, the result line and the list chooser are drawn here. A guest has neither. */
export function NativeProductWishHost(){
 const ui=useContext(UiContext),host=ui?.host;
 useEffect(()=>{if(!host)return;host(1);return()=>host(-1);},[host]);
 return ui?<><WishStatus/><WishChooser/></>:null;
}
// This callback is supplied by the owner provider, so all hearts share one journal.
const ChoiceContext=createContext<((product:WishProduct,saved?:SavedProductWish)=>void)|null>(null);
/** On a card the button is the bookmark alone; on a product's own page (`labeled`) it says what it does. Where no
 * provider wraps the screen there is nothing to save to, and no button. */
export function NativeProductWishButton({product,labeled=false}:{product:WishProduct;labeled?:boolean}){
 const controller=useContext(Context),choose=useContext(ChoiceContext),guestLogin=useContext(GuestChoiceContext);
 const empty=useMemo(()=>({lists:[],saved:[],ready:false,busy:false,pending:null,issue:'',notice:'',retryAt:0}),[]);
 const state=useSyncExternalStore(controller?.subscribe??(()=>()=>{}),controller?.getSnapshot??(()=>empty),controller?.getSnapshot??(()=>empty));
 if(!controller&&!guestLogin)return null;
 const saved=state.saved.find(s=>s.productKey===product.kind+':'+product.id),disabled=!guestLogin&&(!controller||!state.ready||state.busy||!!state.pending);
 return <Pressable accessibilityRole="button" accessibilityLabel={`${guestLogin?'登入後加入願望清單':saved?'已加入願望，移除':'加入願望清單'}：${product.title}`} accessibilityState={{selected:!!saved,disabled}} disabled={disabled} style={labeled?[s.labeled,disabled&&{opacity:.5}]:s.heart} onPress={event=>{event.stopPropagation();if(guestLogin){guestLogin();return;}if(!controller)return;if(state.lists.length===1){if(!saved&&!state.lists[0].remaining){choose?.(product,saved);return;}void controller.submit(controller.operation(product,state.lists[0].id,saved));}else choose?.(product,saved);}}><Ionicons name={saved?'bookmark':'bookmark-outline'} size={labeled?21:23} color={saved||labeled?iosColors.tint:iosColors.label}/>{labeled&&<Text style={s.labeledText}>{saved?'已加入願望清單':'加入願望清單'}</Text>}</Pressable>;
}
const s=StyleSheet.create({sheetBackdrop:{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(0,0,0,.35)'},sheet:{maxHeight:'88%',backgroundColor:iosColors.surface,borderTopLeftRadius:24,borderTopRightRadius:24,overflow:'hidden'},status:{padding:12,borderTopWidth:1,borderColor:iosColors.separator,backgroundColor:iosColors.surface},text:{...iosType.body,color:iosColors.label},small:{...iosType.footnote,color:iosColors.secondaryLabel},row:{flexDirection:'row',gap:16,flexWrap:'wrap'},control:{minHeight:48,minWidth:48,justifyContent:'center'},link:{...iosType.body,color:iosColors.tint},header:{minHeight:64,paddingHorizontal:16,flexDirection:'row',alignItems:'center',gap:12,borderBottomWidth:1,borderColor:iosColors.separator},title:{...iosType.title2,color:iosColors.label,flex:1},content:{padding:20,gap:16},option:{minHeight:64,borderWidth:1,borderColor:iosColors.separator,borderRadius:12,padding:12,flexDirection:'row',gap:12,alignItems:'center'},selected:{borderColor:iosColors.tint,backgroundColor:iosColors.tintSoft},confirm:{minHeight:52,borderRadius:12,backgroundColor:iosColors.tint,alignItems:'center',justifyContent:'center',padding:12},confirmText:{...iosType.headline,color:'white'},heart:{minWidth:48,minHeight:48,borderRadius:24,backgroundColor:iosColors.surface,alignItems:'center',justifyContent:'center'},labeled:{flexGrow:1,minWidth:150,minHeight:48,paddingHorizontal:14,paddingVertical:10,borderRadius:12,borderWidth:1,borderColor:iosColors.tint,backgroundColor:iosColors.surface,flexDirection:'row',gap:8,alignItems:'center',justifyContent:'center'},labeledText:{...iosType.headline,color:iosColors.tint,flexShrink:1}});
