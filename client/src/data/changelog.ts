export interface ChangelogEntry {
    version: string;
    date: string;
    title: string;
    type: 'Frontend' | 'Backend' | 'Fullstack';
    items: {
        type: 'Fix' | 'Enhancement' | 'New' | 'Security';
        content: string;
    }[];
    verificationCase?: string;
    details?: string;
}

export const changelogData: ChangelogEntry[] = [
 {version:'2.0.880',date:'2026-12-24',title:'探索頁按鈕不掉字、說明改白話，返回一次只退一步',type:'Fullstack',items:[{type:'Enhancement',content:'探索頁的商品卡在名稱上面寫出來源（蝦皮、旋轉拍賣、Facebook…），按鈕縮短成「看原賣場」「看原文」，手機上不再掉到第二行；件數改寫成「會員刊登 1 件，網路上找到 79,293 件」；篩選視窗改說「賣家沒寫價格或狀況的，用價格或狀況篩選時不會列出來」；商品頁同一件提醒只寫一次。'},{type:'Enhancement',content:'「最新優先」把沒有照片的商品往後放一天，清單不會一打開就是空白格子；價格和原價排序不變。'},{type:'Fix',content:'登入後在首頁點開吻合的商品，按返回只關掉商品，不再離開首頁；從代問返回會回到那件商品。'},{type:'Fix',content:'手機的商品分類進到子分類後，按返回先回主分類，再按一次才關掉視窗。'},{type:'Fix',content:'分享商品到 LINE 或 Facebook 時，預覽文字不再出現內部的查核用語。'},{type:'Fix',content:'首頁的商品視窗上緣不再露出一條沒蓋住的畫面；探索頁選了分類後，框線不再缺一角；還沒關注任何贈物類型時，按鈕不再寫「停止贈物通知」。'}]},
 {version:'2.0.879',date:'2026-12-24',title:'商品頁先看照片，篩選視窗按返回只關視窗',type:'Frontend',items:[{type:'Enhancement',content:'商品頁的照片移到名稱下面，最先看到；原文網址改成「到蝦皮看原賣場」「到 Facebook 看原文」這類按鈕；日期改寫「收錄日期」「原文日期」「刊登日期」；商品說明不再出現內部的查核用語。'},{type:'Fix',content:'探索頁開著篩選、預算、分類或贈物通知時按返回，只會關掉視窗、留在原本的清單。'},{type:'Enhancement',content:'首頁用一句話寫出站上有多少件二手商品可以逛；登入頁的 Weesh 說明改成「原本用 Weesh 的人請看這裡」，使用條款連結只留頁尾一組。'},{type:'Fix',content:'使用條款更新日期，並把幾句不通順的句子改成白話，規定內容不變。'}]},
 {version:'2.0.878',date:'2026-12-24',title:'探索頁按返回會先關掉商品',type:'Fullstack',items:[{type:'Fix',content:'在探索頁點開商品後按瀏覽器或手機的返回，會先關掉商品、回到剛才的清單位置，不再直接離開網站；從代問返回時，會先回到那件商品，再回到原本載入的清單。'},{type:'Enhancement',content:'探索頁開頭多一句話說明這裡是什麼；件數加上千分位；沒有人代問時不再顯示「0 人代問中」；地區選單只列縣市。'}]},
 {version:'2.0.877',date:'2026-12-10',title:'探索地圖放上所有有公開位置的商品',type:'Fullstack',items:[{type:'Enhancement',content:'探索地圖不再只放已載入的 60 件：所有符合條件、有公開位置的商品都在地圖上，縮圖堆上的數字是那裡的件數。點開一堆後每次載入 60 件，往下捲動繼續載入，已排好的縮圖不會跳動。沒有公開位置的商品不放上地圖，地圖上方會寫出件數，可以點去商品列表看。'}]},
 {version:'2.0.876',date:'2026-12-05',title:'刊登好物可以直接選「贈物」',type:'Frontend',items:[{type:'New',content:'刊登好物的新舊狀態多了「贈物（免費送）」：選了售價就是免費贈送、不用自己填 0，「可議價」會收起來；商品會自動放進贈物專區，關注這個類型的人會收到通知。要改回收錢，把新舊狀態改回二手或全新再填售價。App 會在下一版一起更新。'}]},
 {version:'2.0.875',date:'2026-12-04',title:'AI 額度用完時，按下去之前就會看到滿載說明',type:'Fullstack',items:[{type:'New',content:'行銷小助手、拍照刊登的 AI 辨識和願望照片辨識，在 AI 額度用完或忙線時，按鈕旁會先寫「滿載」和從幾點開始；工作會留在排隊，恢復後自動接著做，不用重新按，並寫明次數怎麼算。'},{type:'Fix',content:'照片辨識遇到 AI 額度用完時，照片會留在排隊等恢復，不再直接判失敗。'}]},
 {version:'2.0.874',date:'2026-12-04',title:'商品可以一直顯示在地圖上，地點也更好選',type:'Fullstack',items:[{type:'New',content:'勾選在地圖顯示後，商品的大約位置（約 2 公里範圍）會顯示到這次刊登結束（賣出、下架或到期）；延長刊登會一起延長，隨時可以在「我的商品」停止。'},{type:'New',content:'已上架的商品可以改地點；改地點時要在同一個畫面勾選，新位置才會在地圖顯示。'},{type:'Enhancement',content:'選地點時，路名或地標搜尋、縣市與行政區選單、地圖上的大頭針三者會一起移動；淡藍色圓圈標出買家看得到的大約範圍。'}]},
 {version:'2.0.873',date:'2026-12-04',title:'AI 排隊會顯示前面幾件和大約多久',type:'Fullstack',items:[{type:'New',content:'拍照刊登的 AI 辨識和行銷小助手排隊時，會顯示前面還有幾件、大約多久完成；AI 服務暫停或連不上時，會寫從幾點開始，恢復後自動接著做，不用重新按。'},{type:'Fix',content:'行銷小助手的生圖服務暫時沒有額度時，工作會留在排隊等恢復，不再直接失敗；一天內沒有恢復才停止，不扣次數。沒有完成時會寫原因。'},{type:'Fix',content:'網頁的「已儲存」改成狀態文字；有一件商品正在儲存時，其他會被擋下的按鈕會先停用。辨識 3 次都沒有成功的照片不再顯示「重新辨識」。'}]},
 {version:'2.0.872',date:'2026-12-04',title:'拍照刊登的 AI 建議恢復正常',type:'Backend',items:[{type:'Fix',content:'剛上傳的照片在相簿服務還沒準備好原圖時，AI 讀不到照片，拍照刊登的 AI 建議因此每次都失敗；現在剛上傳的照片會先由我們的伺服器提供，AI 也會在讀不到時稍候重試。'}]},
 {version:'2.0.871',date:'2026-12-03',title:'返回回到上一步',type:'Fullstack',items:[{type:'Fix',content:'網站的「返回」改成回到你剛才所在的頁面（例如從探索的商品去代問，返回就回到那件商品和原本的搜尋）；直接打開連結進來時，才回到所屬的上一層。'},{type:'Fix',content:'App 的聊天室和代問改成開在目前的畫面上，返回就回到原處，不再跳到社交分頁；分頁切換後保留原本的篩選與位置，Android 返回鍵一次退一步。App 的部分隨下一版 App 更新。'}]},
 {version:'2.0.870',date:'2026-12-03',title:'代問清單顯示時間、由新到舊',type:'Fullstack',items:[{type:'Fix',content:'Wishlist AI 代問清單改成最近有動態（送出問題、賣家回覆）的排最上面，原本的順序是亂的；每一則都會顯示最後動態的時間。'},{type:'Fix',content:'App 聊天清單的時間在昨天以前會加上日期，不再只顯示幾點幾分。'}]},
 {version:'2.0.869',date:'2026-12-03',title:'已關注贈物就不再顯示介紹卡',type:'Fullstack',items:[{type:'Enhancement',content:'已關注贈物類型的人，進贈物專區不再看到「關注贈物通知」介紹卡，商品直接在最上面；面交安全提醒移到頁尾。'},{type:'Fix',content:'尊榮版的代問額度說明不再寫「每週一重置」。'}]},
 {version:'2.0.868',date:'2026-12-03',title:'贈物抽籤只算真正的使用者',type:'Backend',items:[{type:'Fix',content:'贈物自動代問的留言人數與抽籤不再算入我們自己的測試帳號，留言寫的人數就是真正想索取的使用者人數。'}]},
 {version:'2.0.867',date:'2026-12-01',title:'贈物通知信的商品連結',type:'Fullstack',items:[{type:'Fix',content:'贈物通知 Email 的商品連結改成直接開那件商品的頁面；之前寄出的信裡的舊連結也會自動轉到商品頁，不再顯示「探索連結參數不正確」。'}]},
 {version:'2.0.866',date:'2026-11-30',title:'Threads 的二手商品也能代問',type:'Fullstack',items:[{type:'New',content:'收錄 Threads 上公開的二手出售與贈送串文；這些商品也能用 Wishlist AI 代問：由我們的 Threads 帳號在原串文底下公開回覆，附上你寫的問題原文、不含你的帳號資料，賣家在同一串回覆後轉給你。'}]},
 {version:'2.0.865',date:'2026-11-30',title:'贈物代問畫面說明更正',type:'Frontend',items:[{type:'Fix',content:'贈物的代問對話改說明「由 Wishlist 用統一的文字向贈送者表示想索取，不附你寫的文字」，不再寫成附上你寫的問題原文；也不再顯示本週代問次數，改為「贈物代問不限次數，也不用代問額度」。'}]},
 {version:'2.0.864',date:'2026-11-30',title:'贈物代問不限次數',type:'Fullstack',items:[{type:'Enhancement',content:'新贈物自動代問不再有每天件數上限，也不用代問額度；親自對贈物代問同樣不用額度。關注的類型有新贈物就統一幫你代問，多人想要時贈送者答應後抽籤。'},{type:'Enhancement',content:'贈物通知設定拿掉「每天最多自動代問」與額度說明；贈物的代問畫面改為說明不限次數。'}]},
 {version:'2.0.863',date:'2026-11-30',title:'新贈物自動代問與抽籤',type:'Fullstack',items:[{type:'New',content:'關注贈物時可以打開「新贈物自動代問」：有新的贈物就由 Wishlist 立刻統一幫你向贈送者表示想索取，不用自己寫內容；每天最多 1 到 3 件，每次用掉 1 次代問額度。'},{type:'New',content:'多人想要同一件贈物時只問一次，並照實告訴贈送者有幾位想索取；贈送者答應給之後抽籤選出一位，抽中與沒抽中都會通知。晚到的人會收到「已有人排隊」，沒有代問就退回額度。'},{type:'Enhancement',content:'贈物通知改成在視窗裡設定、設定頁顯示摘要；讀取或儲存沒成功時會自己重新讀取、重新傳送。'}]},
 {version:'2.0.862',date:'2026-11-30',title:'贈物專區與贈物通知',type:'Fullstack',items:[{type:'New',content:'新增「贈物專區」分類：免費贈送的商品集中在這裡，再依家具、3C、親子等類型細分，在探索的分類選單就能選到。'},{type:'New',content:'可以關注想要的贈物類型，有新的贈物上架就用 App 推播通知你，也可以另外寄 Email；到「設定 › 通知」或贈物專區設定。'},{type:'Enhancement',content:'0 元的商品在列表、商品頁與地圖都顯示「免費贈送」。'}]},
 {version:'2.0.861',date:'2026-11-30',title:'露天、Dcard、旋轉拍賣、蝦皮的商品也能代問',type:'Fullstack',items:[{type:'New',content:'來自露天、Dcard、旋轉拍賣與蝦皮的商品也能用 Wishlist AI 代問：露天在商品問與答提問，Dcard 在原文留言，旋轉拍賣與蝦皮用平台聊聊私訊賣家，一樣附上你寫的問題原文、不含你的帳號資料。'},{type:'Enhancement',content:'聊聊開頭的說明改成依商品來源平台說明代問方式；賣家隔幾天才回覆也能轉回給你。'}]},
 {version:'2.0.860',date:'2026-11-30',title:'代問留言附上買家原文',type:'Fullstack',items:[{type:'Enhancement',content:'代問改由 Wishlist.AI 粉絲專頁在原貼文留言，附上買家寫的問題原文，賣家能直接回答；Wishlist.AI 無法留言的貼文改由合作專頁代問。'},{type:'Enhancement',content:'問題含電話、Email、LINE 或連結時不會公開原文，只詢問是否仍在售、售價及取貨方式。聊聊開頭的說明已加註留言會公開。'}]},
 {version:'2.0.859',date:'2026-11-29',title:'登入過期時仍可查看分享的商品',type:'Frontend',items:[{type:'Fix',content:'瀏覽器裡留著已過期的登入紀錄時（例如 Threads、LINE 等 App 的內建瀏覽器，或很久沒開的瀏覽器），打開別人分享的商品、刊登或願望連結不再被帶到登入頁，會直接顯示分享內容，並提示可以重新登入。'},{type:'Fix',content:'探索、服務條款、重設密碼等不需要帳號的頁面，登入過期時同樣留在原頁；需要帳號的頁面維持先登入、登入後回到原頁。'}]},
 {version:'2.0.858',date:'2026-11-27',title:'舊版探索商品詳情可直接分享',type:'Frontend',items:[{type:'Fix',content:'從舊版探索地圖開啟商品詳情後，可直接分享商品與公開連結。'}]},
 {version:'2.0.857',date:'2026-11-27',title:'修正分享連結的瀏覽器相容性',type:'Frontend',items:[{type:'Fix',content:'從通訊軟體或較舊的瀏覽器開啟公開商品或願望分享連結時，可以直接查看分享內容。'}]},
 {version:'2.0.856',date:'2026-11-19',title:'商品可加入願望清單與分享；願望分享附上連結',type:'Fullstack',items:[{type:'New',content:'每一種商品的詳情（站內刊登、公開來源、合作來源）都有「加入願望清單」與「分享商品」；分享內容是一行文字加上商品頁網址，公開來源與合作來源商品也有自己的商品頁，不必登入就能打開。'},{type:'New',content:'「我的願望」的每個願望可以「分享這個願望」：先看到將送出的文字與連結，再開啟分享選單或複製。收到的人不必登入就能打開連結，只會看到願望的名稱與預算，照片、備註與參考連結不會分享。'},{type:'Enhancement',content:'商品與願望的分享文字在網頁與 APP 相同；分享連結貼到 LINE 等通訊軟體時會顯示商品名稱、價格與照片，或願望名稱與預算。'},{type:'Fix',content:'未登入打開別人分享的願望清單連結時，登入後會回到那份清單。'}]},
 {version:'2.0.855',date:'2026-11-13',title:'登入與帳號頁面重新整理',type:'Frontend',items:[{type:'Enhancement',content:'登入頁只留下標題、帳號、密碼、忘記密碼、登入按鈕與註冊入口，手機上不用捲動就能按登入；隱私權政策與使用條款收成頁面下方一行小字。'},{type:'Enhancement',content:'「Weesh → Wishlist.ai：帳號與資料說明」移到登入與註冊表單下方，預設收合成一行，點開可閱讀並記住；內容與記住的方式不變。'},{type:'Enhancement',content:'重新寄送驗證信只在登入被告知 Email 尚未驗證時出現；「我已有驗證連結」「我已有重設連結」移到重寄驗證信與忘記密碼頁。註冊、忘記密碼、重設密碼、Email 驗證改用同一套版面，每頁只列出下一步會用到的連結。'}]},
 {version:'2.0.854',date:'2026-11-12',title:'探索自動載入與高CP分類件數',type:'Fullstack',items:[{type:'Enhancement',content:'探索商品列表滑到接近底部時自動載入下一批商品；讀取失敗或需要稍候時改由「探索更多商品」按鈕手動重試，地圖模式維持按鈕。'},{type:'Enhancement',content:'篩選頁選擇「高CP激推」時，主分類、子分類選項與「套用條件」按鈕會顯示該分類目前的高CP商品件數；高CP激推的分類選單件數也改為計算激推商品本身。'}]},
 {version:'2.0.853',date:'2026-11-12',title:'探索排序新增原價折數與省最多',type:'Fullstack',items:[{type:'New',content:'探索頁的排序新增「原價折數低至高」「原價折數高至低」「比原價省最多」，三個動態（你會想要、最新上架、高CP激推）都能用；依商品卡上「約參考原價 N 折」的同一組數字排序。'},{type:'Enhancement',content:'排序在伺服器端完成，往下載入更多時順序連續、不重複不漏；還沒有參考原價的商品一律排在最後，並在清單上方說明。'}]},
 {version:'2.0.852',date:'2026-11-11',title:'首頁自動比對所有願望',type:'Fullstack',items:[{type:'Enhancement',content:'登入後的首頁一打開就把每個願望和所有商品（站內刊登與公開來源）比對好，每個願望直接顯示最吻合的商品，不必再一個一個選願望去探索搜尋。'},{type:'Enhancement',content:'點商品直接在首頁看詳情；移除「今天想找什麼？」願望選單、「不套用願望，瀏覽商品地圖」與首頁地圖預覽。'}]},
 {version:'2.0.851',date:'2026-11-11',title:'探索與來源地圖第一次開啟的速度',type:'Fullstack',items:[{type:'Enhancement',content:'第一次打開探索時，前幾張商品縮圖與「詢問中／喜歡」人數改為和頁面程式同時開始下載，不再等商品清單回來才開始。'},{type:'Enhancement',content:'第一次打開來源線索地圖時，第一件的大圖與清單前幾張縮圖也同時開始下載。'}]},
 {version:'2.0.850',date:'2026-11-10',title:'商品頁第一次開啟的速度',type:'Fullstack',items:[{type:'Enhancement',content:'第一次打開商品頁時，第一張照片改為和頁面程式同時開始下載，不再等商品資料回來才開始。'},{type:'Enhancement',content:'未登入打開舊版探索連結時，公開來源數量和頁面程式同時讀取。'}]},
 {version:'2.0.849',date:'2026-11-10',title:'第一次開啟的速度',type:'Frontend',items:[{type:'Enhancement',content:'第一次造訪時，頁面需要的程式與公開資料改為和主程式同時開始下載，不再一段接一段等待；首頁、探索、商品頁與來源線索地圖的開啟時間各少一到兩次往返。'},{type:'Enhancement',content:'一般探索不再先下載地圖程式庫，開啟探索地圖或舊版分享連結時才載入。'},{type:'Enhancement',content:'首頁四張功能介紹圖改用 WebP，下載量由約 2.4 MB 降到約 0.26 MB，畫面相同。'}]},
 {version:'2.0.848',date:'2026-11-10',title:'首頁開啟速度',type:'Fullstack',items:[{type:'Enhancement',content:'登入後首頁的願望配對改為一次讀取全部願望與各自的第一頁配對，不再逐一願望等待；配對結果與排序和原本相同。'}]},
 {version:'2.0.847',date:'2026-11-10',title:'頁面開啟速度',type:'Fullstack',items:[{type:'Enhancement',content:'探索、首頁與探索內的商品詳情改讀預先整理好的公開目錄，開啟時間由數秒降到一秒左右，顯示內容與原本相同。'},{type:'Enhancement',content:'來源線索地圖先用一次讀取畫出所有位置與件數；清單改為捲到底或按「載入更多來源」再讀下一頁。'},{type:'Enhancement',content:'切換頁面不再固定等待，開過的頁面會立即顯示。'}]},
 {version:'2.0.820',date:'2026-10-26',title:'探索地圖與參考原價說明',type:'Fullstack',items:[{type:'Enhancement',content:'探索列表與地圖共用搜尋及篩選；依分類排列已載入商品縮圖，選取後可辨認原公開概略位置，沒有有效公開位置的商品另外列出。'},{type:'Enhancement',content:'商品以約參考原價幾折呈現比較，點擊可查看參考原價及來源；沒有足夠依據時不顯示折數。'},{type:'Fix',content:'私人草稿的照片與未使用行銷圖可一併移除，保留已使用生成額度；地圖讀取失敗時明確提示並可手動重載。'}]},
 {version:'2.0.819',date:'2026-10-25',title:'每週代問額度與分開的贊助方案',type:'Fullstack',items:[{type:'New',content:'未訂閱者每週一台灣時間 00:00 重新取得 3 次免費代問；同筆重試與同輪更正不重複扣次，原詢問與回覆仍可查閱。'},{type:'Security',content:'贊助、尊榮訂閱與行銷加值使用獨立商品及驗單帳本，贊助不會開通尊榮；購買依各平台實際開放狀態顯示。'}]},
 {version:'2.0.745',date:'2026-10-24',title:'代問身分核對與未送達進度',type:'Fullstack',items:[{type:'Enhancement',content:'代問工具逐次核對指定專頁與原帖，保留歷史回執；未成功發布的代問顯示進度及原文連結，供買家自行詢問，不冒稱賣家已收到或同意價格。'}]},
 {version:'2.0.739',date:'2026-10-24',title:'探索公開商品與來源分頁修正',type:'Frontend',items:[{type:'Fix',content:'探索預設列表可查看目前公開的站內刊登，未在地圖顯示的商品不再被誤隱藏；地圖仍遵守原顯示同意與期限。'},{type:'Fix',content:'公開來源採分頁載入，超過500筆也保留已讀結果並可繼續載入，不再整批報錯歸零。'}]},
 {version:'2.0.738',date:'2026-10-24',title:'公開來源數量',type:'Fullstack',items:[{type:'New',content:'首頁與探索顯示目前實際公開可讀的來源筆數；數量為 0 或尚未確認時不顯示，並註明庫存待確認。'}]},
 {version:'2.0.737',date:'2026-10-22',title:'未提供地區的外部來源可搜尋',type:'Fullstack',items:[{type:'New',content:'探索搜尋新增「未提供地區的商品」清單：沒有地區的外部來源不放上地圖，但搜得到，並註明面交地點需聯絡賣家後才知道，寄送不受影響。'},{type:'Fix',content:'只知道縣市的外部來源，各縣市都能以概略位置顯示，不再限於臺北市。'},{type:'New',content:'資料庫來源商品可顯示原貼文照片：照片備份到 Flickr 後依商品逐張對應，詳情頁顯示照片與數量核對。'},{type:'Enhancement',content:'資料庫來源商品不再因 48 小時或發文超過兩個月而自動下架，只在重查發現已售出或已刪文時撤下。'}]},
 {version:'2.0.733',date:'2026-10-12',title:'探索查詢證據',type:'Frontend',items:[{type:'New',content:'既有探索查詢可唯讀檢視與匯出分頁、公開識別、終頁及去重證據，不新增請求。'},{type:'Fix',content:'未開放、404、失敗或未完成明確區分，不當成功零件；逐件權利與現貨仍待核實。'}]},
 {version:'2.0.729',date:'2026-10-12',title:'行銷示意圖清楚標示',type:'Frontend',items:[{type:'Enhancement',content:'商品分享頁與探索商品預覽在行銷圖下方顯示繁中／英文示意圖標示，保留原照片與圖片順序。'},{type:'Fix',content:'探索商品詳情的圖片說明區分原照與行銷示意圖；圖片載入失敗時仍保留示意圖標示。'}]},
 {version:'2.0.726',date:'2026-10-11',title:'商品分享預覽據實顯示照片',type:'Backend',items:[{type:'Fix',content:'未提供商品照片時，分享預覽保留名稱、價格與連結，移除被誤標為商品照片的網站通用圖。'},{type:'Enhancement',content:'分享預覽優先使用原商品照片；只有已選用的行銷圖時，圖片說明明確標示為行銷示意圖。'}]},
 {version:'2.0.723',date:'2026-10-11',title:'原付款平台訂閱管理說明',type:'Frontend',items:[{type:'Enhancement',content:'尊榮版訂閱區新增 Apple 與 Google Play 官方管理說明，依原付款平台與訂閱帳號查看步驟。'},{type:'Security',content:'說明連結不包含帳號資料；購買仍暫停，開啟說明不會變更訂閱或開通權益。'}]},
 {version:'2.0.720',date:'2026-10-11',title:'重新登入後返回原頁面',type:'Frontend',items:[{type:'Fix',content:'在登入頁遇到舊登入失效時，重新登入仍可返回原本的探索、聊天或商品管理頁。'},{type:'Security',content:'返回位置沿用安全檢查，無效頁面與外部網址仍回到願望清單首頁。'}]},
 {version:'2.0.717',date:'2026-10-11',title:'願望清單滿額提示',type:'Frontend',items:[{type:'Fix',content:'清單已滿時在新增前顯示容量提示，件數包含尚未載入的願望；仍可編輯現有資料，重新讀取核對最新容量。'},{type:'Enhancement',content:'最後一個名額保存後立即更新滿額狀態；原待確認操作繼續查核，不會自動重送或丟棄。'}]},
 {version:'2.0.714',date:'2026-10-11',title:'面交預約摘要即時同步',type:'Frontend',items:[{type:'Fix',content:'面交詳情成功更新或查回原操作結果後，聊天室摘要同步顯示同一狀態，無須等待重新整理。'},{type:'Fix',content:'較早的讀取回覆不覆寫最新結果；待確認操作與未送出訊息繼續保留，不會自動重送。'}]},
 {version:'2.0.684',date:'2026-10-09',title:'私人待審半自動匯入',type:'Backend',items:[{type:'New',content:'管理者可分批匯入人工整理或獲准使用的 CSV／JSON，保留待審游標、查閱紀錄與成對匯出；未知授權及庫存維持待確認。'},{type:'Security',content:'母檔準備綁定雙版本與雜湊，拒絕讀取中變動；不自動公開商品、不新增操作畫面。'}]},
 {version:'2.0.683',date:'2026-10-09',title:'三件既有來源的限定維護',type:'Backend',items:[{type:'Enhancement',content:'依單次核准維護三件既有來源的查核與照片紀錄；保留原商品識別及時效門檻，在售與賣家授權仍待確認。'}]},
 {version:'2.0.681',date:'2026-10-07',title:'來源同步工具與私人回執保護',type:'Backend',items:[{type:'Security',content:'部署需逐次核准的受限來源同步工具與私人回執驗證；核准工作清單維持空，不執行商品匯入或新增公開操作入口。'}]},
 {version:'2.0.669',date:'2026-10-04',title:'全台合作招募與直接聯絡入口',type:'Fullstack',items:[{type:'Enhancement',content:'合作頁與表單歡迎全台來源洽談，先雙北小量試點；提供 Wishlist.AI 的 Hank、EClaw 合作名片及 Email，保留逐件授權與原收件流程。'}]},
 {version:'2.0.662',date:'2026-10-04',title:'帳號讀取與公開查詢限流隔離',type:'Fullstack',items:[{type:'Fix',content:'公開查詢受限時仍可核對已登入帳號；帳號讀取須先確認身分並保留有限額度，前端分開等待，不重送操作或清除上次確認內容。'}]},
 {version:'2.0.642',date:'2026-10-04',title:'買家搜尋、代售紀錄查詢與多輪詢問',type:'Fullstack',items:[{type:'Fix',content:'明確非販售QA商品停止買家推薦與新交易；搜尋、篩選及列表模式可透過網址保留。'},{type:'New',content:'只查本人已歸檔且同意代理詢問的代售來源，依商品ID引用原紀錄，自刊聊天排除；未知面交不猜測。'},{type:'Fix',content:'已交付詢問可逐次同意追問，保留各輪回執與賣家回覆，不把晚回或重試當作新的送達。'},{type:'Enhancement',content:'來源照片可查已收錄與實際載入狀態；無照片明確提示，不假稱未取得授權。'}]},
 {version:"2.0.641",date:"2026-10-03",title:"商品地圖顯示操作恢復",type:"Fullstack",items:[{type:"Fix",content:"手動地圖顯示與停止保留原操作結果；回覆中斷後重開先查核，不會重複續期。原期限與其他裝置後續狀態分開顯示，確認支援鍵盤及繁中／英文。"}]},
 {version:"2.0.639",date:"2026-10-03",title:"iOS 社群安全與手動地圖顯示",type:"Fullstack",items:[{type:"Security",content:"登入前呈現 18 歲使用條款；聊天可檢舉不當內容並取得人工處理收件編號。"},{type:"Enhancement",content:"商品刊登可拒絕地圖顯示，每次手動同意一小時後停止，不因重開或延長刊登自動續期。"}]},
 {version:"2.0.605",date:"2026-10-03",title:"台北縣市示意與原生來源契約",type:"Fullstack",items:[{type:"Enhancement",content:"原生來源識別概略位置，逐件保留照片、名稱與原帖標價；只知台北市時明示行政區未明示，不猜取貨點。"}]},
 {version:"2.0.597",date:"2026-10-03",title:"來源線索的縣市概略位置",type:"Fullstack",items:[{type:"Enhancement",content:"有原帖地區依據的來源可顯示縣市示意位置，明確標示非取貨點，不提供精確距離或導航；在售與交易仍待確認。"}]},
 {version:"2.0.593",date:"2026-10-03",title:"來源聊天完整原操作恢復",type:"Fullstack",items:[{type:"Fix",content:"完整加密保存原問題與同意內容，重新開啟先查核本人回執；可明確重試原操作或撤回，紀錄讀取失敗時先恢復再送出。來源聊天支援繁中與英文。"}]},
 {version:"2.0.589",date:"2026-10-03",title:"探索來源搜尋的明確重試",type:"Frontend",items:[{type:"Fix",content:"來源商品讀取失敗後停止自動更新，保留已讀內容與搜尋文字；等待結束後可按重新搜尋恢復，支援繁中與英文。"}]},
 {version:"2.0.584",date:"2026-10-03",title:"來源商品沿用探索與聊聊",type:"Fullstack",items:[{type:"Enhancement",content:"來源商品沿用原卡片、詳情及單次Agent收件；回覆綁定同商品與原收件，未核路由與照片權利時維持待確認。"}]},
 {version:"2.0.445",date:"2026-10-02",title:"讀取詢問不建立空白收件",type:"Fullstack",items:[{type:"Fix",content:"讀取改用唯讀 GET，沒有紀錄時明確提示；只有按保存問題才建立收件，保留既有詢問歷史。"}]},
 {version:"2.0.444",date:"2026-10-02",title:"來源詢問回執與帳號隔離",type:"Frontend",items:[{type:"Fix",content:"未知結果沿用原請求並讀回已存詢問，切換帳號清除私人狀態，刷新到期線索。"}]},
    {version:"2.0.443",date:"2026-10-02",title:"來源線索地圖與可撤回詢問",type:"Fullstack",items:[{type:"New",content:"公共地點来源線索獨立於商品與結帳，支援同意後人工轉交詢問；不代表庫存或授權已核實。"}]},
    { version: "2.0.442", date: "2026-10-01", title: "公開願望清單隱私修補", type: "Backend", items: [
        { type: "Security", content: "公開清單排除隱藏商品，僅回傳公開欄位，件數依可見商品計算並避免快取。" }
    ] },
    { version: "2.0.441", date: "2026-09-30", title: "收件通知回覆窗口", type: "Backend", items: [
        { type: "Fix", content: "合作與匿名意見通知使用已驗證聯絡信箱作為 Reply-To，拒絕無效信箱與標頭注入。" }
    ] },
    { version: "2.0.440", date: "2026-09-30", title: "合作與意見可靠收件", type: "Fullstack", items: [
        { type: "Fix", content: "合作使用專用表單，匿名意見亦先保存並提供收件編號，AI 失敗不阻斷收件。" },
        { type: "Enhancement", content: "記錄通知狀態並防止重複提交，供管理者查閱與聯絡回覆；合作說明支援多行。" }
    ] },
    {
        version: "2.0.0",
        date: "2026-09-22",
        title: "Wishlist.ai 二手願望地圖",
        type: "Fullstack",
        items: [
            { type: "New", content: "新增新品／二手商品地圖、搜尋、篩選與願望清單交叉配對。" },
            { type: "New", content: "新增商品刊登、實拍照片、選填失效日（未填預設 30 天）與刊登狀態管理。" },
            { type: "New", content: "新增買賣雙方聊天、面交提議與雙方確認流程。" },
            { type: "Security", content: "強化帳號工作階段撤銷、刪除復原、管理權限、檢舉與商品審核流程。" },
            { type: "Enhancement", content: "新增 iOS／Android 原生 App API、隔離整合測試與媒體清理機制。" }
        ],
        verificationCase: "server/src/__tests__/integration, mobile/src/__tests__, mobile/ios/WishlistNativeQATests",
        details: "完成 Wishlist.ai 原生雙平台 MVP 與正式後端所需的刊登、探索、願望、聊天、面交及安全基礎建設。"
    },
    {
        version: "1.1.0",
        date: "2026-02-04",
        title: "MCP Integration Phase 2",
        type: "Backend",
        items: [
            { type: "New", content: "Implemented MCP Tools: create_wishlist and add_item." },
            { type: "Enhancement", content: "Updated SKILL.md with new tool documentation." }
        ],
        verificationCase: "server/src/mcp/index.ts",
        details: "AI agents can now create wishlists and add items directly via MCP tools, improving agentic capabilities."
    },
    {
        version: "1.0.1",
        date: "2026-02-04",
        title: "Deployment Automation & Changelog Feature",
        type: "Fullstack",
        items: [
            { type: "New", content: "Added Changelog page to track version history." },
            { type: "Enhancement", content: "Automated Railway deployment via GitHub Actions." }
        ],
        verificationCase: "ChangelogPage.tsx, .github/workflows",
        details: "Implemented a dedicated page for users to see update history and automated the CI/CD pipeline to trigger deployments only after successful checks."
    }
];
