import express, { type RequestHandler } from 'express';

// The build names everything in assets/ after its content, so a file under one name never changes. A browser may keep it: without this
// it asked again for all of them on every visit, and the service worker downloaded a second time what the page had just loaded.
const NAMED_BY_CONTENT = /[\\/]assets[\\/][^\\/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/;

/** The built site. Whatever keeps its name across releases (index.html, sw.js, web-version.json, icons) is asked for again every time. */
export const clientFiles = (buildRoot: string): RequestHandler => express.static(buildRoot, {
    setHeaders: (res, file) => { if (NAMED_BY_CONTENT.test(file)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); },
});
