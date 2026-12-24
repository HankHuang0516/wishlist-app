import { ArrowLeft } from "lucide-react";
import { Button } from "../components/ui/Button";
import { supportText } from "../lib/supportCopy";
import { getDisplayLocale } from "../utils/localization";
import { useGoBack } from "../lib/goBack";

export default function TermsOfUse() {
    const isZh = getDisplayLocale().startsWith('zh');
    // Opened directly or in a new tab there is no page to go back to: go to the home page instead of leaving the site.
    const goBack = useGoBack("/");

    const Header = ({ title }: { title: string }) => (
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b mb-6 px-4 py-3 flex items-center shadow-sm">
            <Button variant="ghost" className="mr-4 min-h-11 min-w-11 hover:bg-transparent" aria-label={supportText("返回")} onClick={goBack}>
                <ArrowLeft className="w-6 h-6 text-gray-600" aria-hidden="true" />
            </Button>
            <h1 className="text-lg font-bold text-muji-primary truncate">{title}</h1>
        </div>
    );

    if (isZh) {
        return (
            <div className="container mx-auto px-4 py-8 pb-24">
                <Header title="使用條款 (Terms of Use)" />
                <section className="mb-6 space-y-2"><h2 className="text-xl font-semibold">贊助、訂閱、行銷額度與代問</h2><p>方案依付款平台實際開放狀態提供。純贊助只有 NT$90 一檔，不包含尊榮或行銷權益。尊榮訂閱基準 NT$90／月，按月自動續訂，包含尊榮代問與每月 100 次行銷額度；行銷加值基準 US$1／10 次，不限期。其他地區以原付款平台顯示的金額為準。</p><p>未訂閱者每週一台灣時間 00:00 重新取得 3 次免費代問，不累積。您明確授權的新一輪代問，在我們收件後才算一次；查看、在同一輪更正、重試同一筆，都不會重複計次。我們收件，不保證問題已送達賣家、商品仍在售或會成交。</p><p>請於原付款平台管理訂閱或申請退款。刪除 Wishlist 帳號不會取消平台訂閱；單次贊助不會轉為訂閱。權益要等我們的伺服器核實付款後才會生效；不確定付款是否成功時，請先查看原本那筆交易。</p></section>
                <div className="prose prose-slate max-w-none text-muji-secondary space-y-6">
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">1. 同意條款</h2>
                        <p>
                            歡迎使用 Wishlist.ai（以下簡稱「本服務」）。本服務由 Wishlist.ai 團隊（以下簡稱「我們」）提供。
                            當您訪問或使用本服務時，即表示您已閱讀、理解並同意受本使用條款（以下簡稱「本條款」）的約束。
                            如果您不同意本條款的任何部分，請勿使用本服務。
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">2. 服務內容</h2>
                        <p>
                            Wishlist.ai 提供一個跨平台的願望清單管理工具，允許使用者儲存、管理和分享來自不同電子商務網站的商品連結。
                            我們致力於利用 AI 技術優化您的購物整理體驗。
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">3. 使用者帳戶與安全</h2>
                        <p>
                            為了使用本服務的特定功能，您可能需要註冊帳戶。您同意提供真實、準確且完整的個人資料。
                            您有責任維護您帳戶密碼的機密性，並對您帳戶下的所有活動負責。
                            若發現帳戶有任何未經授權的使用，請立即通知我們。
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">4. 使用者規範</h2>
                        <p>本服務限年滿 18 歲使用。對不當內容及濫用行為採零容忍；違規內容可被移除，濫用者的使用權可被限制或終止。</p><p>可在商品詳情檢舉商品，在聊天室檢舉不當內容或對方，並封鎖對方停止新訊息。檢舉交由人工查閱；收件不代表已移除內容。</p><p>商品地圖不是使用者即時定位。站內商品的大約位置須由賣家同意才會顯示，最長到這次刊登結束（賣出、下架或到期）；可不顯示或隨時停止。來源圖釘僅為公開地區示意。</p><p>使用本服務時，您承諾絕不從事以下行為：</p>
                        <ul className="list-disc pl-5 mt-2 space-y-1">
                            <li>上傳、張貼或傳輸任何非法、有害、威脅、辱罵、騷擾、侵害他人隱私或智慧財產權的內容。</li>
                            <li>干擾或破壞本服務的運作、伺服器或網路。</li>
                            <li>試圖未經授權存取本服務的任何部分。</li>
                            <li>使用本服務進行任何違反法律法規的活動。</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">5. 智慧財產權</h2>
                        <p>
                            本服務及其原始內容（不包括使用者提供的內容）、功能和設計均為 Wishlist.ai 及其授權人的財產，
                            受著作權、商標和其他智慧財產權法律的保護。
                        </p>
                        <p className="mt-2">
                            您在願望清單中儲存的商品連結及相關公開資訊（如商品圖片、標題），其原始智慧財產權歸屬於原購物網站或原作者。
                            本服務僅為了便利使用者整理而進行合理的索引與展示。
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">6. 免責聲明</h2>
                        <p>
                            本服務按「現狀」和「現有」基礎提供。我們不對服務的可用性、準確性、可靠性或特定用途的適用性作出任何保證。
                            對於因使用或無法使用本服務而導致的任何直接、間接、附帶或後果性損害，我們概不負責。
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">7. 條款修改</h2>
                        <p>
                            我們保留隨時修改本條款的權利。修改後的條款將公佈於本頁面。
                            您在條款修改後繼續使用本服務，即視為您已接受修改後的條款。
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">8. 聯絡我們</h2>
                        <p>
                            如果您對本條款有任何疑問，請透過本服務內的「意見回饋」功能或相關聯絡方式與我們聯繫。
                        </p>
                    </section>

                    <div className="pt-6 text-sm text-gray-500">
                        最後更新日期：2026-12-24
                    </div>
                </div>
            </div>
        );
    } else {
        return (
            <div className="max-w-4xl mx-auto pb-8">
                <Header title="Terms of Use" />
                <section className="mb-6 space-y-2"><h2 className="text-xl font-semibold">Support, subscriptions, credits and inquiries</h2><p>Offers depend on availability through the payment platform. The only support option is NT$90, with no Premium or marketing benefits. Premium has a base price of NT$90/month, renews monthly and includes Premium inquiries and 100 marketing uses per month. A non-expiring 10-use marketing pack has a US$1 base price. Other regions use the price shown by the original platform.</p><p>Non-subscribers receive 3 free inquiries every Monday at 00:00 Taiwan time, without carryover. A newly authorized round of inquiry counts once, when we receive it. Reading it, correcting it in the same round or retrying the same one does not count again. Our receiving it does not guarantee that it reached the seller, that the item is still for sale, or a transaction.</p><p>Manage subscriptions and request refunds through the original platform. Deleting your Wishlist account does not cancel platform subscriptions. One-time support never becomes a subscription. Benefits take effect only after our server verifies the payment; if you are not sure a payment went through, check the original transaction first.</p></section>
                <div className="px-4 prose prose-slate max-w-none text-muji-secondary space-y-6">
                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">1. Acceptance of Terms</h2>
                        <p>
                            Welcome to Wishlist.ai (the "Service"). This Service is provided by the Wishlist.ai team ("we", "us", or "our").
                            By accessing or using the Service, you signify that you have read, understood, and agree to be bound by these Terms of Use ("Terms").
                            If you do not agree to any part of these Terms, please do not use the Service.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">2. Service Description</h2>
                        <p>
                            Wishlist.ai provides a cross-platform wishlist management tool that allows users to save, manage, and share product links from various e-commerce websites.
                            We are dedicated to using AI technology to optimize your shopping organization experience.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">3. User Accounts & Security</h2>
                        <p>
                            To use certain features of the Service, you may need to register for an account. You agree to provide true, accurate, and complete personal information.
                            You are responsible for maintaining the confidentiality of your account password and for all activities that occur under your account.
                            Please notify us immediately of any unauthorized use of your account.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">4. User Conduct</h2>
                        <p>You must be at least 18 years old to use this service. We have zero tolerance for objectionable content and abusive behavior. Violating content may be removed and abusive users may have access restricted or terminated.</p><p>Report items from their details, and report objectionable messages or users from the chat. Block a user to stop new messages. Reports enter human review; receipt does not mean content has been removed.</p><p>The item map does not show live user locations. An in-app item's approximate location appears only with the seller's consent, and at most until that listing ends (sold, removed or expired). Sellers can choose not to show it or stop at any time. Source pins illustrate public areas only.</p><p>When using the Service, you agree not to engage in the following:</p>
                        <ul className="list-disc pl-5 mt-2 space-y-1">
                            <li>Uploading, posting, or transmitting any content that is illegal, harmful, threatening, abusive, harassing, or infringes on others' privacy or intellectual property rights.</li>
                            <li>Interfering with or disrupting the operation of the Service, servers, or networks.</li>
                            <li>Attempting unauthorized access to any part of the Service.</li>
                            <li>Using the Service for any illegal activities.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">5. Intellectual Property</h2>
                        <p>
                            The Service and its original content (excluding content provided by users), features, and functionality are the property of Wishlist.ai and its licensors
                            and are protected by copyright, trademark, and other intellectual property laws.
                        </p>
                        <p className="mt-2">
                            The original intellectual property rights of product links and related public information (such as product images, titles) saved in your wishlist belong to the original shopping websites or creators.
                            The Service indexes and displays this information solely for the convenience of user organization.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">6. Disclaimer</h2>
                        <p>
                            The Service is provided on an "AS IS" and "AS AVAILABLE" basis. We make no warranties regarding the availability, accuracy, reliability, or fitness for a particular purpose of the Service.
                            We shall not be liable for any direct, indirect, incidental, or consequential damages resulting from the use or inability to use the Service.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">7. Modifications to Terms</h2>
                        <p>
                            We reserve the right to modify these Terms at any time. The modified Terms will be posted on this page.
                            Your continued use of the Service after the modification of Terms constitutes your acceptance of the modified Terms.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3 text-muji-primary">8. Contact Us</h2>
                        <p>
                            If you have any questions about these Terms, please contact us via the "Feedback" function within the Service.
                        </p>
                    </section>

                    <div className="pt-6 text-sm text-gray-500">
                        Last updated: 2026-12-24
                    </div>
                </div>
            </div>
        );
    }
}
