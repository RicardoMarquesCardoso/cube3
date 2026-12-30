// Profile photos and life-counter wound portraits: JPEG files in public/portraits (the name carries a content
// hash), so they are cached by the browser instead of travelling inside app.js on every new version.
export const PHOTOS: Record<string,string> = {
 "gui": "portraits/gui-cf00a710.jpg",
 "zeca": "portraits/zeca-ad044279.jpg",
 "lomba": "portraits/lomba-be35fe81.jpg",
 "miguel": "portraits/miguel-0a7e224b.jpg",
 "camelo": "portraits/camelo-0c232130.jpg",
 "afonso": "portraits/afonso-01eea945.jpg",
 "marques": "portraits/marques-a0ef76eb.jpg"
};
export const WOUNDS: Record<string,Partial<Record<"normal"|"ferido"|"muito_ferido",string>>> = {
 "gui": {
  "normal": "portraits/gui-normal-5bcc9bda.jpg",
  "ferido": "portraits/gui-ferido-e418cfb2.jpg",
  "muito_ferido": "portraits/gui-muito_ferido-10ccbbc6.jpg"
 },
 "zeca": {
  "normal": "portraits/zeca-normal-484b5487.jpg",
  "ferido": "portraits/zeca-ferido-a7883f0e.jpg",
  "muito_ferido": "portraits/zeca-muito_ferido-2f87aa3f.jpg"
 },
 "lomba": {
  "normal": "portraits/lomba-normal-ef85f200.jpg"
 },
 "miguel": {
  "normal": "portraits/miguel-normal-9673fc32.jpg",
  "ferido": "portraits/miguel-ferido-95eed80d.jpg",
  "muito_ferido": "portraits/miguel-muito_ferido-8f14881c.jpg"
 },
 "camelo": {
  "normal": "portraits/camelo-normal-2c1c704f.jpg",
  "ferido": "portraits/camelo-ferido-c6e7710f.jpg",
  "muito_ferido": "portraits/camelo-muito_ferido-8d484421.jpg"
 },
 "afonso": {
  "normal": "portraits/afonso-normal-5c029f02.jpg",
  "ferido": "portraits/afonso-ferido-bb1117a6.jpg",
  "muito_ferido": "portraits/afonso-muito_ferido-ecc0b200.jpg"
 },
 "marques": {
  "normal": "portraits/marques-normal-e1a6211a.jpg",
  "ferido": "portraits/marques-ferido-1a20d46c.jpg",
  "muito_ferido": "portraits/marques-muito_ferido-133c2f70.jpg"
 }
};
