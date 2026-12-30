// Shared by customer forms and APIs. Compare a simplified copy only.
// Hash the exact password as entered, including spaces and capitalisation.
export const passwordHint='Use 15–128 characters. Try several unrelated words. Avoid common passwords, your name, email and company name.';
export type CustomerIdentity={email?:string;company?:string;name?:string};
const common=new Set([
  'password','passwords','passwordpassword','passw0rd','p@ssword','changeme','letmein','welcome','welcomehome',
  'welcomeback','administrator','admin','adminadmin','default','iloveyou','iloveyouforever','trustnoone',
  'qwerty','qwertyuiop','qwertyuiopasdfghjkl','qwertyuiopasdfghjklzxcvbnm','qwerty123456789',
  'asdfghjkl','qazwsxedcrfvtgbyhnujmikolp','thisisapassword','thisismypassword','thisismynewpassword',
  'correcthorsebatterystaple','thequickbrownfoxjumpsoverthelazydog','nextrade','nextradeauctions','nextradeauctionscoin'
]);
const compact=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu,'');
export function passwordIssue(password:unknown,identity:CustomerIdentity={}):string {
  if(typeof password!=='string'||password.length>256||Array.from(password).length<15||Array.from(password).length>128)
    return 'Use 15–128 characters for your password.';
  if(!password.trim()||/[\r\n\p{Cs}]/u.test(password))return 'Choose a password without line breaks or invalid characters. Spaces alone are not enough.';
  const key=compact(password);
  const simple=key.replace(/^\d+|\d+$/g,'');
  const predictable='Choose a less common password. Try a longer phrase with unrelated words.';
  if(Array.from(password.trim()).length<8 || /^(.{1,12})\1+$/su.test(password.trim().toLowerCase()) ||
     (key.length>=15 && (/^(.{1,12})\1+$/u.test(key)||['1234567890','0123456789','9876543210','abcdefghijklmnopqrstuvwxyz','qwertyuiopasdfghjklzxcvbnm'].some(s=>s.repeat(14).includes(key)))) ||
     common.has(key)||common.has(simple)||common.has(simple.replace(/0/g,'o').replace(/3/g,'e').replace(/4/g,'a').replace(/5/g,'s'))||
     /^(?:password|welcome|qwerty|admin|nextrade|auction|login|changeme|letmein)+$/.test(simple))
    return predictable;
  const email=identity.email?.trim()||'';
  for(const field of [email,email.split('@')[0],identity.company,identity.name]){
    if(!field)continue;
    const value=compact(field);
    if(value.length>=3 && (key===value||simple===value||simple===value+'password'||simple===value+'admin'||simple===value+'login'))
      return 'Choose a password unrelated to your name, email or company.';
  }
  return '';
}
