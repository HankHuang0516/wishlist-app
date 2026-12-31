/** One small line under the site's header while something already shown cannot be read again. It takes no room of its own, so
 *  coming and going moves nothing on the page, stays in view however far the page is scrolled, and lets taps through. */
export default function ConnectionLine({ text }: { text: string }) {
  return <div className="pointer-events-none sticky top-[3.75rem] z-40 -mt-6 mb-6 flex h-0 justify-center">
    {text && <p role="status" className="h-fit max-w-[calc(100vw-1.5rem)] rounded-full bg-stone-800 px-3 py-0.5 text-center text-xs leading-5 text-white">{text}</p>}
  </div>;
}
