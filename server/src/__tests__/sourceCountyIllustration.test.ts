import {parseLead,leadDTO,leadCurrent} from '../lib/sourceLeadRules';
import {countyIllustration,COUNTY_ILLUSTRATION_SOURCE} from '../lib/sourceCountyIllustration';
const now=new Date('2026-10-03T01:40:00Z');
const make=()=>{const county='桃園市',url='https://www.facebook.com/groups/123456789/posts/987654321';const p=countyIllustration(county)!;return {archiveItemId:'SYNTHETIC-COUNTY',libraryFileId:'libfile_'+'a'.repeat(32),archiveVersion:1,archiveSha256:'a'.repeat(64),title:'合成候選玩具',summary:'來源線索，庫存與交易待確認。',canonicalUrl:url,county,district:'桃園區',publicPlaceName:county+'概略示意位置',publicAddress:county+'（概略位置，非取貨點）',latitude:p.latitude,longitude:p.longitude,postedEarliestAt:'2026-10-01T00:00:00Z',postedLatestAt:'2026-10-01T23:59:59Z',checkedAt:'2026-10-03T01:30:00Z',evidence:{sourceUrl:url,sourcePublic:true,publicSourceRef:'review:synthetic-public',dateRef:'review:synthetic-date',locationRef:'review:synthetic-county',coordinateRef:'source:post-dataset-25489',locationSourceUrl:url,coordinateSourceUrl:COUNTY_ILLUSTRATION_SOURCE,publicPlace:false,locationType:'COUNTY_ILLUSTRATION',sourceMeetingPointConfirmed:false,independentlyReviewed:true,selfWrittenSummary:true,noCopiedTextOrImages:true,noPrivateData:true,reviewRef:'review:synthetic-approved',countyIllustration:{county,sourceUrl:url,sourceCountyRef:'review:synthetic-original-county',representativeKey:p.key,approvalRef:'consent:synthetic-county-only'}}};};
describe('county illustration never becomes a verified pickup or qualified listing',()=>{
 test('accepts bound county representative and exposes explicit safe label',()=>{const b=make(),row={...parseLead(b,now),id:'11111111-1111-4111-8111-111111111111',status:'PUBLISHED'} as any;expect(leadCurrent(row,now)).toBe(true);const dto=leadDTO(row);expect(dto.locationPrecision).toBe('COUNTY_ILLUSTRATION');expect(dto.stockStatus).toBe('UNKNOWN');expect(dto.qualifiedSupply).toBe(false);expect(dto.checkoutEnabled).toBe(false);expect(dto.notice).toContain('非取貨點');expect(dto).not.toHaveProperty('evidence');});
 test('rejects invented coordinates, wrong county/district, false meeting claims and private addresses',()=>{for(const patch of [{latitude:25.1},{county:'高雄市',district:'桃園區'},{district:'板橋區'},{publicAddress:'桃園市桃園區合成住家123號'},{evidence:{...make().evidence,publicPlace:true}},{evidence:{...make().evidence,sourceMeetingPointConfirmed:true}},{evidence:{...make().evidence,coordinateSourceUrl:'https://example.invalid/guess'}},{evidence:{...make().evidence,countyIllustration:{...make().evidence.countyIllustration,sourceUrl:'https://example.invalid/other'}}}])expect(()=>parseLead({...make(),...patch},now)).toThrow();});
 test('keeps fourteen-day source and privacy gates',()=>{for(const patch of [{postedEarliestAt:'2026-07-01T00:00:00Z'},{checkedAt:'2026-09-01T01:00:00Z'},{summary:'seller@example.com'},{evidence:{...make().evidence,sourcePublic:false}},{evidence:{...make().evidence,noPrivateData:false}}])expect(()=>parseLead({...make(),...patch},now)).toThrow();});
 test('cannot relabel an unverified point as a concrete public meeting point',()=>{expect(()=>parseLead({...make(),evidence:{...make().evidence,locationType:'PUBLIC_MEETING_POINT',countyIllustration:undefined}},now)).toThrow();});
});

const cityOnly=()=>{const b=make(),county='臺北市',point=countyIllustration(county)!;return {...b,county,district:'行政區未明示',publicPlaceName:county+'概略示意位置',publicAddress:county+'（概略位置，非取貨點）',latitude:point.latitude,longitude:point.longitude,evidence:{...b.evidence,countyIllustration:{...b.evidence.countyIllustration,county,representativeKey:point.key,districtStatus:'UNKNOWN'}}};};
test('Taipei city-only retains unknown district with explicit evidence and never infers pickup',()=>{const b=cityOnly();expect(parseLead(b,now).district).toBe('行政區未明示');for(const patch of [{district:'未明示'},{district:'亂填區'},{county:'新北市'},{evidence:{...b.evidence,countyIllustration:{...b.evidence.countyIllustration,districtStatus:undefined}}},{district:'中正區'},{publicAddress:'臺北市中正區合成路12號'}])expect(()=>parseLead({...b,...patch},now)).toThrow();});

test('every county has one bound representative; any county may keep an explicitly unknown district',()=>{
 const counties=['臺北市','新北市','桃園市','基隆市','新竹市','新竹縣','苗栗縣','臺中市','彰化縣','南投縣','雲林縣','嘉義市','嘉義縣','臺南市','高雄市','屏東縣','宜蘭縣','花蓮縣','臺東縣','澎湖縣','金門縣','連江縣'];
 const keys=new Set(counties.map(c=>countyIllustration(c)!.key));expect(keys.size).toBe(counties.length);
 for(const county of ['臺中市','彰化縣']){const b=cityOnly(),point=countyIllustration(county)!,row={...b,county,publicPlaceName:county+'概略示意位置',publicAddress:county+'（概略位置，非取貨點）',latitude:point.latitude,longitude:point.longitude,evidence:{...b.evidence,countyIllustration:{...b.evidence.countyIllustration,county,representativeKey:point.key}}};
  expect(parseLead(row,now).district).toBe('行政區未明示');expect(()=>parseLead({...row,latitude:countyIllustration('臺北市')!.latitude},now)).toThrow();}
});

test('a no-area record is DB-only and must keep every location field empty',()=>{
 const b=make(),contact={...b,county:null,district:null,publicPlaceName:null,publicAddress:null,latitude:null,longitude:null,libraryFileId:null,archiveVersion:null,archiveSha256:null,evidence:{sourceUrl:b.canonicalUrl,sourcePublic:true,publicSourceRef:'review:synthetic-public',dateRef:'review:synthetic-date',publicPlace:false,locationType:'SELLER_CONTACT_REQUIRED',sourceMeetingPointConfirmed:false,independentlyReviewed:true,selfWrittenSummary:true,noCopiedTextOrImages:true,noPrivateData:true,reviewRef:'review:synthetic',sourceCheckRef:'source:synthetic-check'}};
 expect(parseLead(contact,now,true).latitude).toBeNull();
 expect(()=>parseLead(contact,now,false)).toThrow();
 for(const patch of [{latitude:23},{county:'臺南市'},{publicAddress:'臺南市某地'}])expect(()=>parseLead({...contact,...patch},now,true)).toThrow();
 expect(()=>parseLead({...contact,evidence:{...contact.evidence,publicPlace:true}},now,true)).toThrow();
 const dto=leadDTO({...parseLead(contact,now,true),id:'11111111-1111-4111-8111-111111111111',status:'PUBLISHED'} as any);expect(dto.locationPrecision).toBe('CONTACT_FOR_LOCATION');expect(dto.notice).toContain('能不能寄送、在哪面交請先問賣家');
});

// The App installed from the stores (2.0.27) refuses a source item with any field outside this list, and then
// opens nothing. A new field must be left out until that App can no longer be in use, or be asked for by the client.
test('a public source item carries only fields the installed App knows',()=>{
 const known=['id','kind','title','summary','canonicalUrl','county','district','publicPlaceName','publicAddress','latitude','longitude','postedEarliestAt','postedLatestAt','checkedAt','stockStatus','qualifiedSupply','checkoutEnabled','notice','publicFacts','coordinateSourceUrl','coordinateAttribution','media','photoCompleteness','contactRouting','locationPrecision','dateBasis','firstObservedAt'];
 const row={...parseLead(make(),now),id:'11111111-1111-4111-8111-111111111111',status:'PUBLISHED',media:[]} as any;
 for(const dto of [leadDTO(row),leadDTO(row,true),leadDTO(row,true,true)])expect(Object.keys(dto).filter(k=>!known.includes(k))).toEqual([]);
});
