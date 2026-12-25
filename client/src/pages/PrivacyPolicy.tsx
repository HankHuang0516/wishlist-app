import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Button } from "../components/ui/Button";
import { supportText } from "../lib/supportCopy";
import { getDisplayLocale } from "../utils/localization";
import { useGoBack } from "../lib/goBack";

export default function PrivacyPolicy() {
    const isZh = getDisplayLocale().startsWith("zh");
    // Opened directly or in a new tab there is no page to go back to: go to the home page instead of leaving the site.
    const goBack = useGoBack("/");

    return (
        <div className="container mx-auto px-4 py-8 pb-24">
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b mb-6 px-4 py-3 flex items-center shadow-sm">
                <Button variant="ghost" className="mr-4 min-h-11 min-w-11 hover:bg-transparent" aria-label={supportText("返回")} onClick={goBack}>
                    <ArrowLeft className="w-6 h-6 text-gray-600" aria-hidden="true" />
                </Button>
                <h1 className="text-lg font-bold text-muji-primary truncate">{isZh ? "隱私權政策" : "Privacy Policy"}</h1>
            </div>
            {isZh ? (
                <div className="prose prose-slate max-w-none text-muji-secondary space-y-6">
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">1. 適用範圍</h2>
                        <p>本政策說明 Wishlist.ai 網頁與 iOS、Android App 如何處理您使用願望清單、商品刊登、探索地圖及買賣聊天時的資料。您可以選擇不提供非必要資訊；部分功能需要帳號或您主動提供的內容才能運作。</p>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">2. 我們處理的資料</h2>
                        <ul className="list-disc pl-5 mt-2 space-y-1">
                            <li><strong>帳號與個人資料：</strong>註冊需要顯示名稱、電子郵件和密碼；手機號碼和生日可以不填。註冊後您可以在設定填寫暱稱、真實姓名、寄送地址和頭像，並決定手機號碼、電子郵件、真實姓名、地址、生日和頭像要不要公開；顯示名稱和暱稱是公開的。電子郵件用來驗證帳號、重設密碼與寄送您選擇的通知。密碼以雜湊方式儲存，不以明文保存。</li>
                            <li><strong>您建立的內容：</strong>願望、商品名稱與價格、描述、連結、上傳或拍攝的照片、刊登地點、聊天訊息、代問的問題、面交安排，以及檢舉、意見回饋與合作表單的內容（包括您在表單留下的 Email 與聯絡人）。您主動操作的喜歡與賣家追蹤也會連結至帳號保存。</li>
                            <li><strong>付款與權益：</strong>購買開放時，處理原平台交易識別碼、帳號綁定、訂閱期限、每週代問次數與行銷額度，以核對付款、恢復權益及防止重複申領。驗單憑證加密保存，完整付款卡號由原平台處理，本服務不保存。刪除帳號時清除驗單憑證與綁定並解除購買記錄的本人關聯；必要財務及防重複申領紀錄仍保留。刪除帳號不會取消商店訂閱。</li>
                            <li><strong>位置：</strong>您可手動設定地區，或選擇授予使用期間的定位權限來找附近商品。公開地圖上的商品位置採概略座標；面交地點僅提供相關對話參與者查看，不作為公開地圖標記。</li>
                            <li><strong>技術與分析資料：</strong>為登入、安全、除錯與維運所需的 IP 位址、裝置／瀏覽器資訊、使用時間及服務日誌。網頁使用 Cookie 或本機儲存空間保持登入與設定。Google Analytics 透過隔離框架取得頁面功能分類與彙總使用事件，不傳送網址查詢參數、驗證碼、願望名稱、商品連結或帳號識別碼；瀏覽器要求 Do Not Track 或 Global Privacy Control 時不載入分析框架。</li>
                        </ul>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">3. 使用目的與 AI 處理</h2>
                        <p>探索頁的 CP 評估只傳送公開商品名稱、規格、明示狀況、標價及經查核的站外新品原價資料給 AI 服務供應商；不傳送私人願望、帳號、聊天或精確位置。評分以站外同型號／規格新品原價為基準，保留原價來源與查核時間；上市建議售價不代表目前最低新機價。　我們使用上述資料提供帳號、願望比對、商品搜尋與地圖、刊登管理、聊天與面交安排、客服、安全防濫用及服務維運。當您使用圖片辨識或商品文案等 AI 功能時，相關照片與您提供的商品資訊可能交由 AI 處理服務分析，以產生建議；AI 結果可能有誤，刊登前請自行核對。</p>
                        <p>聊天補傳的商品照片依對話成員權限提供存取，不會因補傳照片而自動送交 AI 辨識；伺服器會重新編碼並移除 EXIF 中繼資料。照片畫面本身仍可能包含個人資訊，請在傳送前自行檢查。</p>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">4. 公開範圍與服務供應商</h2>
                        <p>您刊登的商品資訊、照片及概略地圖位置會提供其他使用者瀏覽或分享。願望及個人資料依服務功能與您的可見性設定顯示；聊天與面交詳情不會作為公開刊登內容。我們不出售個人資料。為營運服務，必要資料可能由雲端託管、照片儲存（包括 Flickr）、AI 處理及其他技術供應商處理；依法要求或保護服務安全時亦可能揭露必要資料。請勿上傳不願分享或未取得權利的照片與個人資訊。</p>
                        <p>公開賣場會顯示公開名稱、頭像、加入日期、Email 驗證狀態與在售商品；Email 驗證狀態不代表公開您的 Email 地址或身分認證。商品人氣只公開詢問中與喜歡的總人數，不公開名單。詢問中依近七天實際傳訊且對話未結束的不同買家計算；外部來源只表示 Wishlist 內代問。喜歡與私人願望分開，不會將既有私人願望轉為人氣，您可取消喜歡。</p>
                        <p>您使用代問時，我們會用 Wishlist 的帳號把您的問題轉給原賣家，可能是原貼文或賣場上所有人都看得到的留言，不附您的名稱、帳號與聯絡方式。請不要在問題裡寫電話、地址等個人資料。</p>
                        <p>站上有些商品是我們從公開網站整理來的，內容是原頁面公開的商品名稱、價格、照片、地區、簡短說明與原文連結。如果您是原作者，想撤下或更正，請到<Link to="/support" className="underline">支援與聯絡</Link>告訴我們商品連結，不必註冊。</p>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">5. 權限與安全</h2>
                        <p>相機、照片選取和定位由您在使用相關功能時選擇授權；拒絕定位後仍可手動選擇地區。我們採取合理的安全措施，但網路傳輸及電子儲存無法保證絕對安全。</p>
                        <p>若您啟用裝置推播，我們會保存與帳號連結的 App 安裝識別碼、推播權杖、平台及通知偏好，經 Expo、Apple APNs 或 Google FCM 傳送聊天、面交與代問回覆通知，以及您關注的贈物類型有新贈物上架時的贈物通知。贈物通知只在您於通知設定選擇類型後才會傳送，並保存您選擇的類型；若另外選擇 Email，會寄到您已驗證的信箱，最多每 3 小時一封。若打開「新贈物自動代問」，我們會在新贈物上架時，以 Wishlist 統一的文字替您向贈送者表示想索取（不含您的名稱與聯絡方式），不限次數，也不使用代問額度；多人想要同一件時，我們會告訴贈送者人數，並在對方答應贈送後隨機抽出一位。訊息內容預覽預設關閉；您可在通知設定調整分類、預覽或停用此裝置推播，也可在系統設定撤銷通知權限。此識別資料用於服務通知，不用於跨 App 廣告追蹤。停用要求經伺服器確認後，會移除推播權杖，保留裝置停用版本紀錄，以防延遲的舊請求重新啟用；此紀錄會隨帳號刪除，或在確認舊登入失效後清理。已交由通知服務傳送的通知可能稍後才抵達。</p>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">6. 保存、刪除與您的選擇</h2>
                        <p>資料在提供服務、安全與法律所需期間保存。您可以編輯或刪除自己的內容，並透過帳號設定或網頁提出刪除帳號要求。刪除後，資料庫內容與照片等外部儲存資產可能分階段清除；備份、安全紀錄及依法必須保存的資料可能在必要期間保留。其他對話參與者自己發送的訊息不會因您刪除帳號而一併刪除。</p>
                        <p><Link to="/account-deletion" className="underline">在網頁提出刪除帳號與相關資料的要求</Link>（不需重新安裝 App）。</p>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">7. 聯絡與政策更新</h2>
                        <p>若對資料處理、存取、更正或刪除有疑問，請透過<Link to="/support" className="underline">支援頁面</Link>聯絡我們。政策更新會公布於本頁，請定期查看。</p>
                    </section>
                    <div className="pt-6 text-sm text-gray-500">最後更新日期：2026-12-25</div>
                </div>
            ) : (
                <div className="prose prose-slate max-w-none text-muji-secondary space-y-6">
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">1. Scope</h2>
                        <p>This policy explains how the Wishlist.ai website and iOS and Android apps handle data when you use wishlists, listings, the discovery map, and buyer-seller chat. You may choose not to provide optional information; some features require an account or content you submit.</p>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">2. Data we process</h2>
                        <ul className="list-disc pl-5 mt-2 space-y-1">
                            <li><strong>Account and profile:</strong> Registering needs a display name, an email address and a password; a phone number and birthday are optional. Afterwards you may add nicknames, your real name, a delivery address and an avatar in settings, and choose whether your phone number, email address, real name, address, birthday and avatar are public; your display name and nicknames are public. Your email address is used to verify the account, reset the password and send the notices you choose. Passwords are stored as hashes, not plaintext.</li>
                            <li><strong>Content you create:</strong> Wishes, listing titles and prices, descriptions, links, uploaded or captured photos, listing locations, chat messages, questions you ask sellers through us, meetup arrangements, reports, feedback and partnership forms (including the email address and contact name you enter there). Likes and seller follows you explicitly choose are also stored with your account.</li>
                            <li><strong>Payments and benefits:</strong> When purchases are available, we process platform transaction identifiers, account bindings, subscription expiry, weekly inquiry usage and marketing credits to verify payments, restore benefits and prevent duplicate claims. Verification credentials are encrypted; the original platform handles full payment-card numbers, which we do not store. Account deletion clears verification credentials and bindings and detaches purchase records; necessary financial and duplicate-claim records remain. Account deletion does not cancel store subscriptions.</li>
                            <li><strong>Location:</strong> You may select an area manually or optionally allow location access while using the app to find nearby items. Public map listings use approximate coordinates. Meetup locations are visible only to the relevant conversation participants, not as public map markers.</li>
                            <li><strong>Technical and analytics data:</strong> IP address, device/browser information, access times, and service logs needed for sign-in, security, troubleshooting, and operations. The website uses cookies or local storage for sign-in and preferences. Google Analytics receives page categories and aggregate usage events through an isolated frame. URL query parameters, verification tokens, wish names, product links and account identifiers are not sent. The analytics frame is not loaded when the browser requests Do Not Track or Global Privacy Control.</li>
                        </ul>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">3. Purposes and AI processing</h2>
                        <p>Explore value assessments send only public product names, specifications, stated condition and prices to the AI provider, excluding private wishes, accounts, chats and precise locations. Scores use researched new-product prices for the same model and specifications, with original-price sources and check times retained. Launch MSRP does not represent the current lowest new-product price. We use this data to provide accounts, wish matching, product search and maps, listing management, chat and meetup coordination, support, abuse prevention, and service operations. If you use image recognition or AI listing-copy features, relevant photos and product information you submit may be processed by AI service providers to generate suggestions. AI results can be wrong; please review them before publishing a listing.</p>
                        <p>Additional product photos in chat are served according to conversation membership and are not automatically sent to AI recognition. The server re-encodes them and removes EXIF metadata. Visible image content may still contain personal information; review it before sending.</p>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">4. Visibility and service providers</h2>
                        <p>Your published listings, photos, and approximate map locations may be viewed or shared by other users. Wishes and profile details appear according to service features and your visibility settings; chats and meetup details are not public listings. We do not sell personal data. Necessary data may be processed by cloud hosting, photo storage (including Flickr), AI processing, and other technical service providers. We may also disclose necessary data when required by law or to protect the service. Do not upload photos or personal information you lack the right to share.</p>
                        <p>Public stores display public names, avatars, join dates, email-verification status and available listings. Email-verification status does not reveal your email address or verify identity. Product interest exposes only totals of inquiring buyers and likes, never lists of people. Inquiring means distinct buyers who messaged in the past seven days in an ongoing conversation; external sources refer only to inquiries via Wishlist. Likes are separate from private wishes, existing private wishes are never converted into popularity, and you can unlike an item.</p>
                        <p>When you ask a seller through us, we pass your question on from a Wishlist account, possibly as a comment on the original post or shop page that anyone can read, without your name, account or contact details. Please do not write a phone number, address or other personal data in a question.</p>
                        <p>Some items here are gathered from public websites: the name, price, photos, area, a short description and the link of the original page. If you are the original author and want one taken down or corrected, tell us its link on the <Link to="/support" className="underline">support and contact page</Link>. You do not need an account.</p>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">5. Permissions and security</h2>
                        <p>You choose whether to allow camera, photo selection, and location access when using those features. If you decline location access, you can still select an area manually. We use reasonable safeguards, but no online transmission or electronic storage is completely secure.</p>
                        <p>If you enable device push notifications, we store an app-installation identifier, push token, platform and notification preferences linked to your account. Expo, Apple APNs or Google FCM deliver chat, meetup and inquiry-reply notifications, and giveaway notices when new giveaways arrive in the kinds you follow. Giveaway notices are sent only after you choose kinds in notification settings, and we store the kinds you chose; if you also choose email, they go to your verified address, at most one every 3 hours. With auto-ask on, when a new giveaway arrives we ask the giver for you in Wishlist's own words (without your name or contact details), without limit and without using your inquiry allowance; when several people want the same item we tell the giver how many, and once they agree to give it we draw one person at random. Message previews are off by default. Notification settings let you adjust categories and previews or disable push on this device; you can also revoke notification permission in system settings. These identifiers are used for service notifications, not cross-app advertising tracking. After the server confirms a disable request, we remove the push token and retain an installation revocation record to reject delayed old registration requests. This record is erased with the account or cleaned up after older login sessions are confirmed invalid. Notifications already handed to the delivery service may still arrive later.</p>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">6. Retention, deletion, and your choices</h2>
                        <p>We retain data for the time needed to provide the service, maintain safety, and meet legal obligations. You can edit or remove your content and request account deletion in account settings or on the website. Database content and externally stored photos may be removed in stages; backups, safety records, and legally required data may remain for the necessary period. Deleting your account does not delete messages sent by other conversation participants.</p>
                        <p><Link to="/account-deletion" className="underline">Request deletion of your account and related data on the web</Link> without reinstalling the app.</p>
                    </section>
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">7. Contact and updates</h2>
                        <p>For questions about processing, access, correction, or deletion, contact us through the <Link to="/support" className="underline">support page</Link>. Updates to this policy will be posted here; please review it periodically.</p>
                    </section>
                    <div className="pt-6 text-sm text-gray-500">Last updated: 2026-12-25</div>
                </div>
            )}
        </div>
    );
}
