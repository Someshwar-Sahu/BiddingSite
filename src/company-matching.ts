const suffixes = /\b(?:private limited|pvt ltd|limited|ltd|llp|inc|corporation|corp)\.?$/i;

export function normalizeCompanyName(value: string): string {
  return value.normalize('NFKC').toLowerCase().trim()
    .replace(/\./g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(suffixes, '').trim().replace(/\s/g, '');
}

function distance(a: string, b: string): number {
  let row = Array.from({length:b.length+1}, (_, index)=>index);
  for (let i=0;i<a.length;i++) {
    const next=[i+1];
    for (let j=0;j<b.length;j++) next.push(Math.min(row[j+1]+1,next[j]+1,row[j]+Number(a[i]!==b[j])));
    row=next;
  }
  return row[b.length];
}

export function suggestedCompanies<T extends {id:string;name:string;gstin?:string|null}>(companies: T[], name: string, gstin?: string | null): T[] {
  const target=normalizeCompanyName(name);
  return companies.flatMap(company=>{
    const candidate=normalizeCompanyName(company.name);
    if (gstin && gstin.toUpperCase()===company.gstin?.toUpperCase()) return [{company,score:0}];
    if (!target || !candidate) return [];
    if (candidate===target) return [{company,score:1}];
    const limit=target.length>=10?2:target.length>=6?1:0;
    if (!limit || Math.abs(target.length-candidate.length)>limit) return [];
    const gap=distance(target,candidate);
    return gap<=limit?[{company,score:gap+1}]:[];
  }).sort((a,b)=>a.score-b.score || a.company.name.localeCompare(b.company.name) || a.company.id.localeCompare(b.company.id))
    .slice(0,8).map(({company})=>company);
}
