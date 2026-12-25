import { useEffect } from "react";
import { ArrowRight, ExternalLink, ShieldCheck, Sparkles, Store } from "lucide-react";
import { Link } from "react-router-dom";
import { partnerLandingText as pt } from "../lib/partnerLandingCopy";

export default function PartnerPage() {
    useEffect(() => {
        const previousTitle = document.title;
        document.title = pt("供給合作｜Wishlist.ai");
        return () => { document.title = previousTitle; };
    }, []);

    return (
        <div className="mx-auto max-w-5xl space-y-12 pb-12 text-slate-800">
            <section className="overflow-hidden rounded-[2rem] border border-rose-100 bg-gradient-to-br from-rose-50 via-white to-amber-50 px-6 py-12 shadow-sm sm:px-12 sm:py-16">
                <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-rose-200 bg-white/90 px-4 py-2 text-sm font-semibold text-rose-700">
                    <Store className="h-4 w-4" aria-hidden="true" /> {pt("給店家和賣家")} </div>
                <h1 className="max-w-3xl text-4xl font-semibold leading-tight tracking-tight text-slate-900 sm:text-5xl"> {pt("讓好物，遇見正在尋找它的人。")} </h1>
                <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600"> {pt("站上有會員自己刊登的商品，也有我們從蝦皮、露天、旋轉拍賣、Facebook、Threads、Dcard 等網站整理來的二手商品。")} </p>
                <div className="mt-8 flex flex-wrap gap-3">
                    <a href="#cooperation" className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 font-medium text-white transition hover:bg-slate-700"> {pt("查看合作方式")} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </a>
                    <Link to="/partners/inquiry" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 font-medium text-slate-700 transition hover:border-slate-400"> {pt("聯絡 Wishlist.ai")} </Link>
                </div>
                <p className="mt-6 text-sm leading-6 text-slate-500"> {pt("從其他網站整理來的商品，我們不是這些商品的賣家，也不收款。")} </p>
            </section>

            <section aria-label={pt("我們怎麼做")} className="grid gap-4 md:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                    <Sparkles className="h-7 w-7 text-rose-600" aria-hidden="true" />
                    <h2 className="mt-4 text-xl font-semibold">{pt("整理公開的商品資訊")}</h2>
                    <p className="mt-3 leading-7 text-slate-600">{pt("我們整理公開頁面上的商品名稱、價格、照片、地區和簡短說明，讓想找東西的人搜尋得到。")}</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                    <ExternalLink className="h-7 w-7 text-rose-600" aria-hidden="true" />
                    <h2 className="mt-4 text-xl font-semibold">{pt("每件都附原文連結")}</h2>
                    <p className="mt-3 leading-7 text-slate-600">{pt("買賣在原本的網站進行。買家有問題時，我們可能會用自己的帳號，到您的賣場或貼文幫他問。")}</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                    <ShieldCheck className="h-7 w-7 text-rose-600" aria-hidden="true" />
                    <h2 className="mt-4 text-xl font-semibold">{pt("您要求撤下，我們就撤下")}</h2>
                    <p className="mt-3 leading-7 text-slate-600">{pt("不用註冊，也不收費。查到商品已經賣掉，或原文已經不在，我們也會撤下。")}</p>
                </div>
            </section>

            <section id="cooperation" className="grid gap-10 rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm sm:p-10 lg:grid-cols-2">
                <div>
                    <h2 className="text-3xl font-semibold text-slate-900">{pt("想撤下商品")}</h2>
                    <ol className="mt-7 space-y-5 leading-7 text-slate-600">
                        <li><strong className="text-slate-900">{pt("01 準備商品連結。")}</strong> {pt("Wishlist 的網址，或您賣場、貼文的網址都可以。商品很多時，寫平台和店名就好。")}</li>
                        <li><strong className="text-slate-900">{pt("02 告訴我們。")}</strong> {pt("到支援頁按「開啟意見回饋」，留下回覆用的 Email；也可以寄信到這一頁最下面的信箱。")}</li>
                        <li><strong className="text-slate-900">{pt("03 我們撤下並回信。")}</strong> {pt("由人處理，需要一點時間。")}</li>
                    </ol>
                    <Link to="/support" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 font-medium text-slate-900 transition hover:border-slate-500">{pt("到支援頁")} <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
                </div>
                <div className="rounded-2xl bg-slate-50 p-6 sm:p-8">
                    <h2 className="text-xl font-semibold text-slate-900">{pt("想自己提供商品")}</h2>
                    <ul className="mt-5 space-y-4 leading-7 text-slate-700">
                        {(["您可以註冊帳號，自己在 Wishlist.ai 刊登商品。", "商品很多，想用檔案或 API 提供，請填合作表單，我們用 Email 跟您談。", "不需要提供賣場密碼。我們不保證流量或成交。"] as const).map(line => <li key={line} className="flex gap-3"><span className="mt-2.5 h-2 w-2 shrink-0 rounded-full bg-rose-500" />{pt(line)}</li>)}
                    </ul>
                </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-slate-900 p-7 text-white sm:p-10">
                <h2 className="text-2xl font-semibold">{pt("想跟我們談")}</h2>
                <p className="mt-3 max-w-2xl leading-7 text-slate-300">{pt("寫下店名、聯絡人和您想怎麼合作，我們用 Email 回覆。")}</p>
                <Link to="/partners/inquiry" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 font-medium text-slate-900 transition hover:bg-rose-50"> {pt("提出合作意向")} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <div className="mt-4 space-y-2 break-words text-sm"><p>{pt("Wishlist.AI 的 Hank")}</p><div className="flex flex-wrap gap-4"><a className="inline-flex min-h-11 items-center underline underline-offset-4" href="https://eclawbot.com/c/pe3vqm" target="_blank" rel="noopener noreferrer">{pt("EClaw 合作名片")}</a><a className="inline-flex min-h-11 items-center underline underline-offset-4" href="mailto:hankhuang0516@gmail.com">hankhuang0516@gmail.com</a></div></div>
            </section>
        </div>
    );
}
