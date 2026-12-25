import { useState } from "react";
import { ArrowLeft, Bug, Lightbulb, Shield, Sparkles } from "lucide-react";
import { changelogData } from "../data/changelog";
import { t } from "../utils/localization";
import { useGoBack } from "../lib/goBack";
import { webShellText } from "../lib/webShellCopy";

export default function ChangelogPage() {
    // Linked from the footer of every page: Back returns to that page.
    const goBack = useGoBack("/");
    const [shown, setShown] = useState(10);
    const getIcon = (type: string) => {
        switch (type) {
            case 'Fix': return <Bug className="w-4 h-4 text-red-500" />;
            case 'Enhancement': return <Lightbulb className="w-4 h-4 text-amber-500" />;
            case 'New': return <Sparkles className="w-4 h-4 text-green-500" />;
            case 'Security': return <Shield className="w-4 h-4 text-blue-500" />;
            default: return <Sparkles className="w-4 h-4 text-gray-500" />;
        }
    };

    return (
        <div className="max-w-4xl mx-auto px-4 py-8">
            <div className="flex items-center gap-4 mb-8">
                <button type="button" aria-label={t('common.back')} onClick={goBack} className="inline-flex min-h-11 min-w-11 items-center justify-center p-2 hover:bg-gray-100 rounded-full transition-colors">
                    <ArrowLeft className="w-6 h-6 text-gray-600" aria-hidden="true" />
                </button>
                <h1 className="text-2xl font-bold text-gray-900">{webShellText('changelog')}</h1>
            </div>

            <div className="space-y-8">
                {changelogData.slice(0, shown).map(entry => (
                    <div key={entry.version} className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                        <div className="border-b border-gray-100 bg-gray-50/50 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <span className="font-mono text-lg font-bold text-gray-900">v{entry.version}</span>
                            <span className="text-sm text-gray-500">{entry.date}</span>
                        </div>

                        <div className="p-6">
                            <h2 className="text-xl font-semibold text-gray-800 mb-4">{entry.title}</h2>

                            <div className="space-y-3">
                                {entry.items.map((item, i) => (
                                    <div key={i} className="flex items-start gap-3">
                                        <div className="mt-1 shrink-0">
                                            {getIcon(item.type)}
                                        </div>
                                        <span className="text-gray-700 leading-relaxed">{item.content}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                ))}
            </div>
            {shown < changelogData.length && <button type="button" onClick={() => setShown(count => count + 20)} className="mx-auto mt-8 flex min-h-11 items-center rounded-xl border border-gray-300 bg-white px-6 text-sm font-medium text-gray-800 hover:bg-gray-50">{t('changelog.earlier')}</button>}
        </div>
    );
}
