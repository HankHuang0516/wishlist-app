import { Button } from "../components/ui/Button";
import { t } from "../utils/localization";
import { useGoBack } from "../lib/goBack";

export default function NotFound() {
    // Back returns to the page whose link led here; opened directly, to the home page.
    const goBack = useGoBack("/");
    return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-4">
            <h1 className="text-6xl font-bold text-gray-200 mb-4">404</h1>
            <h2 className="text-2xl font-bold text-gray-800 mb-2">{t('common.error')}</h2>
            <p className="text-gray-500 mb-8 max-w-sm">
                The page you are looking for does not exist or has been moved.
            </p>
            <Button className="min-h-11" onClick={goBack}>{t('common.back')}</Button>
        </div>
    );
}
