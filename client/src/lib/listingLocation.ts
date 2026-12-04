export type ListingLocation={county:string;district:string;latitude:string;longitude:string};
export function approximateListingPoint(longitude:number,latitude:number):Pick<ListingLocation,'latitude'|'longitude'> {
 if(!Number.isFinite(latitude)||latitude<20||latitude>26.6||!Number.isFinite(longitude)||longitude<117||longitude>123.8)throw Error('請選擇台灣範圍內的商品約略位置');
 return {latitude:Math.min(26.59,Math.floor(latitude/0.02)*0.02+0.01).toFixed(2),longitude:Math.min(123.79,Math.floor(longitude/0.02)*0.02+0.01).toFixed(2)};
}
/** The area buyers see: a 1.6 km circle (48 segments) around the ~2 km grid cell centre; it reaches every corner of the cell, so the pin is always inside. */
export function publicAreaCircle(point:{lng:number;lat:number}){
 const grid=approximateListingPoint(point.lng,point.lat),lat=Number(grid.latitude),lng=Number(grid.longitude),radius=1600,coordinates:[number,number][]=[];
 for(let i=0;i<=48;i++){const angle=2*Math.PI*i/48;coordinates.push([lng+radius*Math.sin(angle)/(111_320*Math.cos(lat*Math.PI/180)),lat+radius*Math.cos(angle)/111_320]);}
 return {type:'Feature' as const,properties:{},geometry:{type:'Polygon' as const,coordinates:[coordinates]}};
}
