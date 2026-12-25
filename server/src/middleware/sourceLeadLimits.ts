import type {Request} from 'express';
import rateLimit from 'express-rate-limit';

// Pictures must not exhaust search/inquiry admission, so each kind has its own budget per address and minute: small pictures of the lists,
// full-size photos of an opened item, and everything else.
const media = (variant:string) => {const route=new RegExp('^/[a-f0-9-]{36}/media/[a-f0-9-]{36}/'+variant+'/?$','i');return (req:Request) => req.method === 'GET' && route.test(req.path);};
const isThumbnail = media('thumbnail'), isImage = media('image');
/** One person scrolling fast reads about 440 a minute (docs/rate-limits.md); an address is often several people. About 20 KB each, from
 *  memory or from Flickr, which costs nothing per read. Full-size photos are ten times that and are opened one at a time: unchanged. */
export const THUMBNAILS_PER_MINUTE = 1200;
export function sourceLeadLimits() {
  const create = (limit:number,skip:(req:Request)=>boolean) => rateLimit({windowMs:60_000,limit,skip,standardHeaders:true,legacyHeaders:false});
  return [
    create(120,req=>isThumbnail(req)||isImage(req)),
    create(THUMBNAILS_PER_MINUTE,req=>!isThumbnail(req)),
    create(120,req=>!isImage(req)),
  ];
}
