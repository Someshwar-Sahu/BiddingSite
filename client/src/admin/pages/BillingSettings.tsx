import {useState} from 'react';
import {Link,Navigate,useLocation,useNavigate,useParams,useSearchParams} from 'react-router-dom';
import {WorkspaceLayout} from '../../components/WorkspaceLayout';
import {CompanyPicker,panel,secondary,type Company} from './CompanyPeople';
import {ConfirmModal} from '../../components/ConfirmModal';
import {FormMessage,settingsUrl,useSettings,type PinStatus,type Version} from './BillingSettingsControls';
import {ProfileForm,PolicyForm,type Policy,type TextFields} from './BillingProfileForms';
import {BankForm,BillingContactsForm,SecurityForm} from './BillingProtectedForms';
import {SettingsHistory} from './BillingAudit';
import {LegalContactSettings} from './LegalContactSettings';
import type {ResponsibleEmployee} from './ResponsibilityControls';

type Workspace={
  business:Version<TextFields>;bank:Version<TextFields>;policy:Version<Policy>;pin:PinStatus;
};
type CompanySettings={
  profile:Version<TextFields>;policy:Version<Policy>;contacts:Version<{employeeIds:string[]}>;
  candidates:ResponsibleEmployee[];effectiveContacts:ResponsibleEmployee[];defaults:Policy;companyDetails:TextFields;
};
const sections={
  business:'Business Profile',bank:'Bank Details',policies:'Billing Policies',security:'Security',
  companies:'Customer Billing Profiles',legal:'Legal and Privacy',audit:'Audit History',
} as const;
type Section=keyof typeof sections;

function CompanyWorkspace({active,onSecurity,defaults,initialCompany=''}:{active:boolean;onSecurity:()=>void;defaults?:Policy;initialCompany?:string}) {
  const [selected,setSelected]=useState(initialCompany);
  const [profileDirty,setProfileDirty]=useState(false);
  const [pendingCompany,setPendingCompany]=useState<string|null>(null);
  const [hasOpened,setHasOpened]=useState(false);
  const {data:companies,error,loading,reload}=useSettings<Company[]>(active||hasOpened?'/api/admin/companies':'');
  const company=companies?.find(item=>item.id===selected);
  const endpoint=company?settingsUrl+'/companies/'+encodeURIComponent(company.id):'';
  const companyData=useSettings<CompanySettings>(endpoint);
  if (!active && !hasOpened && !companies) return null;
  function switchCompany(id:string) {setSelected(id);setProfileDirty(false);setHasOpened(true);setPendingCompany(null);}
  return <div className="space-y-4">
    <section className={panel}>
      <h2 className="mb-3 text-lg font-bold">Customer Billing Profiles</h2>
      {loading && <p role="status">Loading companies…</p>}
      {error && <><FormMessage error={error}/><button type="button" className={secondary} onClick={reload}>Retry</button></>}
      {companies && <CompanyPicker label="Billing company" directory={{companies,suggestions:[]}} value={selected}
        onChange={id=>{if(id!==selected) {if(profileDirty)setPendingCompany(id);else switchCompany(id);}}}/>}
      {companies && !selected && <p className="mt-3 text-sm text-slate-600">Select a company to view and update its billing settings.</p>}
    </section>
    {companyData.loading && <p role="status">Loading company billing settings…</p>}
    {companyData.error && <><FormMessage error={companyData.error}/><button type="button" className={secondary} onClick={companyData.reload}>Retry</button></>}
    {company && companyData.data && <div key={company.id} className="space-y-4">
      <ProfileForm initial={companyData.data.profile} endpoint={endpoint+'/profile'} companyDetails={companyData.data.companyDetails}
        onDirty={setProfileDirty}/>
      <PolicyForm initial={companyData.data.policy} endpoint={endpoint+'/policy'} defaults={defaults??companyData.data.defaults}/>
      <BillingContactsForm companyName={company.name+' ('+company.id+')'} endpoint={endpoint}
        initial={companyData.data.contacts} candidates={companyData.data.candidates} onSecurity={onSecurity}/>
    </div>}
    <ConfirmModal isOpen={pendingCompany!==null} title="Switch billing company?" message="The current billing profile has unsaved changes. Switching companies discards those edits."
      confirmText="Discard and switch" onConfirm={()=>{if(pendingCompany!==null)switchCompany(pendingCompany);}} onCancel={()=>setPendingCompany(null)}/>
  </div>;
}

function LoadedSettings({data,company,section}:{data:Workspace;company?:string;section:Section}) {
  const navigate=useNavigate();
  const [status,setStatus]=useState(data.pin);
  const security=()=>navigate('/admin/settings/security'+(company?'?company='+encodeURIComponent(company):''));
  return <>
    {section==='business'&&<ProfileForm business initial={data.business} endpoint={settingsUrl+'/business'}/>}
    {section==='bank'&&<BankForm initial={data.bank} onSecurity={security}/>}
    {section==='policies'&&<PolicyForm initial={data.policy} endpoint={settingsUrl+'/policy'}/>}
    {section==='security'&&<SecurityForm status={status} setStatus={setStatus}/>}
    {section==='companies'&&<CompanyWorkspace active defaults={data.policy.values??undefined} onSecurity={security} initialCompany={company}/>}
    {section==='legal'&&<LegalContactSettings/>}
    {section==='audit'&&<div className={panel}><h2 className="text-lg font-bold">Audit History</h2><SettingsHistory/></div>}
  </>;
}

export function BillingSettings() {
  const [params]=useSearchParams();
  const location=useLocation();
  const {section:requested}=useParams();
  const contactCompany=params.get('contacts');
  const company=params.get('company')??undefined;
  const valid=requested&&Object.prototype.hasOwnProperty.call(sections,requested);
  const section=valid?requested as Section:'business';
  if (location.pathname==='/admin/billing/settings'||!valid)
    return <Navigate replace to={'/admin/settings/'+(company||contactCompany?'companies':'business')+location.search}/>;
  const links=Object.entries(sections).map(([id,label])=>({label,active:section===id,
    to:'/admin/settings/'+id+(company?'?company='+encodeURIComponent(company):'')}));
  return <WorkspaceLayout label="Settings sections" links={links}>
    {section==='companies'&&contactCompany?<CompanyContactSettings key={contactCompany} company={contactCompany}/>:
      <GeneralBillingSettings key={section+':'+company} company={company} section={section}/>}
  </WorkspaceLayout>;
}

function CompanyContactSettings({company}:{company:string}) {
  const endpoint=settingsUrl+'/companies/'+encodeURIComponent(company);
  const settings=useSettings<CompanySettings>(endpoint);
  const [security,setSecurity]=useState(false);
  const general=useSettings<Workspace>(security?settingsUrl:'');
  const [pin,setPin]=useState<PinStatus>();
  return <div className="mx-auto max-w-4xl space-y-4 text-slate-900">
    <Link className={secondary} to={'/admin/billing/fees?company='+encodeURIComponent(company)}>Return to fee agreement</Link>
    <h1 className="text-2xl font-bold">Manage Billing Contacts</h1>
    {settings.loading && <p role="status">Loading company billing contacts…</p>}
    {settings.error && <><FormMessage error={settings.error}/><button type="button" className={secondary} onClick={settings.reload}>Retry</button></>}
    {settings.data && <div hidden={security}><BillingContactsForm companyName={settings.data.companyDetails.legalName+' ('+company+')'}
      endpoint={endpoint} initial={settings.data.contacts} candidates={settings.data.candidates} onSecurity={()=>setSecurity(true)}/></div>}
    {security && <div className="space-y-3">
      <button type="button" className={secondary} onClick={()=>setSecurity(false)}>Return to billing contacts</button>
      {general.loading && <p role="status">Loading Security PIN settings…</p>}
      {general.error && <><FormMessage error={general.error}/><button type="button" className={secondary} onClick={general.reload}>Retry</button></>}
      {general.data && <SecurityForm status={pin??general.data.pin} setStatus={setPin}/>}
    </div>}
  </div>;
}

function GeneralBillingSettings({company,section}:{company?:string;section:Section}) {
  const {data,loading,error,reload}=useSettings<Workspace>(settingsUrl);
  return <div className="mx-auto max-w-5xl space-y-4 text-slate-900">
    <header><h1 className="text-2xl font-bold tracking-tight">Billing Settings</h1>
      <p className="mt-1 text-sm text-slate-600">Manage the issuer, receiving account, billing policies and verified company contacts.</p></header>
    {loading && <p role="status" className={panel}>Loading billing settings…</p>}
    {error && <div className={panel}><FormMessage error={error}/><button type="button" className={secondary+' mt-2'} onClick={reload}>Retry</button></div>}
    {data && <LoadedSettings data={data} company={company} section={section}/>}
  </div>;
}
