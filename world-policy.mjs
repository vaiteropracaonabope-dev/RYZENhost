export const EARTH=6371008.8;
export const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
export const radians=d=>d*Math.PI/180;
export const degrees=r=>r*180/Math.PI;
export const wrapLon=x=>((x+180)%360+360)%360-180;
export function advance(latitude,longitude,bearing,meters){
 const p=radians(latitude),l=radians(longitude),b=radians(bearing),a=meters/EARTH;
 const q=Math.asin(clamp(Math.sin(p)*Math.cos(a)+Math.cos(p)*Math.sin(a)*Math.cos(b),-1,1));
 const n=l+Math.atan2(Math.sin(b)*Math.sin(a)*Math.cos(p),Math.cos(a)-Math.sin(p)*Math.sin(q));
 return [degrees(q),wrapLon(degrees(n))];
}
export function splitTile(x,y,level,max=10){
 const base=Math.min(level,max),offset=level-base,div=2**offset;
 return {z:base,x:Math.floor(x/div),y:Math.floor(y/div),u:(x%div)/div,v:(y%div)/div,span:1/div};
}
export const heightFromRGB=(r,g,b)=>r*256+g+b/256-32768;
export function weatherState(current){
 if(!current||!Number.isFinite(current.weather_code)||!Number.isFinite(current.cloud_cover))return null;
 const storm=[95,96,99].includes(current.weather_code),snow=[71,73,75,77,85,86].includes(current.weather_code);
 return {time:current.time,cloud:clamp(current.cloud_cover/100,0,1),storm,snow,rain:clamp(Number(current.precipitation)||0,0,30),temperature:current.temperature_2m,wind:Math.max(0,Number(current.wind_speed_10m)||0),direction:Number(current.wind_direction_10m)||0,gust:Math.max(0,Number(current.wind_gusts_10m)||0),code:current.weather_code};
}
export function weatherUrl(lat,lon){
 return 'https://api.open-meteo.com/v1/forecast?'+new URLSearchParams({latitude:lat.toFixed(2),longitude:lon.toFixed(2),current:'temperature_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m',timezone:'UTC'});
}
export function imageryUrl(kind,z,x,y){
 if(kind==='earth')return 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/'+z+'/'+y+'/'+x+'.jpeg';
 if(kind==='detail')return 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/'+z+'/'+y+'/'+x+'.jpg';
 if(kind==='terrain')return 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'+z+'/'+x+'/'+y+'.png';
 throw new Error('Invalid imagery');
}
export function satelliteLayer(lon){return lon>=90||lon<-165?'Himawari_AHI_Band13_Clean_Infrared':lon<-105?'GOES-West_ABI_Band13_Clean_Infrared':lon>=-105&&lon<=-15?'GOES-East_ABI_Band13_Clean_Infrared':'IMERG_Precipitation_Rate_30min'}
export function satelliteUrl(layer,time,z,x,y){return 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/'+layer+'/default/'+time+'/GoogleMapsCompatible_Level6/'+z+'/'+y+'/'+x+'.png'}
