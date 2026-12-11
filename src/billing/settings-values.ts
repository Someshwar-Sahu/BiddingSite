import {validateGSTIN} from '../compliance-validator.js';
import {BillingSettingsError,type JsonRecord} from './settings-history.js';
import {requirePaise} from './money.js';

export function settingsObject(input:unknown):JsonRecord {
  if (!input || typeof input!=='object' || Array.isArray(input)) throw new BillingSettingsError('Provide a settings object.');
  return input as JsonRecord;
}

export function settingText(input:unknown,label:string,max:number,optional=false,multiline=false) {
  if (optional && (input===undefined || input===null)) return '';
  if (typeof input!=='string') throw new BillingSettingsError(`Enter ${label}.`);
  const value=input.trim();
  const lines=multiline?value.replace(/[\r\n\t]/g,''):value;
  if ((!optional && !value) || value.length>max || /[\x00-\x1f\x7f]/.test(lines))
    throw new BillingSettingsError(`Enter valid ${label} (up to ${max} characters).`);
  return value;
}

function email(input:unknown,optional=false) {
  const value=settingText(input,'a billing email address',254,optional);
  if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new BillingSettingsError('Enter a valid email address.');
  return value;
}

function phone(input:unknown,optional=false) {
  const value=settingText(input,'a contact telephone number',35,optional);
  if (value && (!/^\+?[\d ()-]+$/.test(value) || value.replace(/\D/g,'').length<6)) throw new BillingSettingsError('Enter a valid contact telephone number.');
  return value;
}

function gstin(input:unknown) {
  const value=settingText(input,'a GSTIN',15,true).toUpperCase();
  if (value && !validateGSTIN(value).isValid) throw new BillingSettingsError('Enter a valid GSTIN.');
  return value;
}

export function businessValues(input:JsonRecord) {
  const taxStatus=input.taxStatus;
  if (taxStatus!=='gst-unregistered' && taxStatus!=='gst-registered') throw new BillingSettingsError('Select the actual GST registration status.');
  const registration=gstin(input.gstin);
  if ((taxStatus==='gst-registered')!==Boolean(registration)) throw new BillingSettingsError('GSTIN must match the selected registration status.');
  const designation=settingText(input.designation,'a signatory designation',100,true);
  const signatory=settingText(input.signatory,'a signatory name',150,true);
  if (designation && !signatory) throw new BillingSettingsError('Enter the signatory name for this designation.');
  return {brand:settingText(input.brand,'a trading name',150), legalName:settingText(input.legalName,'the legal provider name',200),
    constitution:settingText(input.constitution,'the actual business constitution',120),
    address:settingText(input.address,'a correspondence address',800,false,true),
    email:email(input.email),phone:phone(input.phone),signatory,designation,taxStatus,gstin:registration};
}

export function companyProfileValues(input:JsonRecord) {
  return {legalName:settingText(input.legalName,'the customer legal business name',200),
    address:settingText(input.address,'a billing address',800,true,true),gstin:gstin(input.gstin),
    contact:settingText(input.contact,'a billing contact name',150,true),email:email(input.email,true),phone:phone(input.phone,true)};
}

export function bankValues(input:JsonRecord) {
  const number=settingText(input.accountNumber,'an account number',34);
  const ifsc=settingText(input.ifsc,'an IFSC',11).toUpperCase();
  if (!/^\d{6,34}$/.test(number)) throw new BillingSettingsError('Enter an account number containing 6–34 digits.');
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw new BillingSettingsError('Enter a valid IFSC.');
  return {bankName:settingText(input.bankName,'the bank name',150),holder:settingText(input.holder,'the account holder name',200),
    accountNumber:number,ifsc,branch:settingText(input.branch,'the bank branch',150,true)};
}

export function safeVersion(input:unknown):number {
  if (typeof input!=='number' || !Number.isSafeInteger(input) || input<0) throw new BillingSettingsError('Reload the current settings before saving.');
  return input;
}

export function policyValues(input:JsonRecord,company=false) {
  const integer=(name:string,label:string,max:number,min=0,nullable=company)=>{
    const value=input[name];
    if (nullable && value===null) return null;
    if (typeof value!=='number' || !Number.isSafeInteger(value) || value<min || value>max)
      throw new BillingSettingsError(`Enter ${label} as a whole number between ${min} and ${max}.`);
    return value;
  };
  const policies={
    unpaidAuctionLimit:integer('unpaidAuctionLimit','an unpaid auction limit',Number.MAX_SAFE_INTEGER),
    payLaterDays:integer('payLaterDays','a pay-later deadline in days',50_000_000,0,true),
    cancellationCutoffMinutes:integer('cancellationCutoffMinutes','a cancellation cutoff in minutes',72_000_000_000),
    verificationGraceMinutes:integer('verificationGraceMinutes','a verification grace in minutes',72_000_000_000),
  };
  if (company) return policies;
  let proposedFeePaise:number|null;
  try { proposedFeePaise=input.proposedFeePaise===null ? null : requirePaise(input.proposedFeePaise,{positive:true}); }
  catch { throw new BillingSettingsError('Enter a positive service fee in whole paise, or leave it unset.'); }
  const reminders=input.reminderDays;
  if (!Array.isArray(reminders) || reminders.length>30 || reminders.some(day=>typeof day!=='number' || !Number.isSafeInteger(day) || day<1 || day>50_000_000)
      || new Set(reminders).size!==reminders.length) throw new BillingSettingsError('Enter up to 30 distinct positive whole-day reminder offsets.');
  return {...policies,proposedFeePaise,quotationValidityDays:integer('quotationValidityDays','a quotation validity in days',50_000_000,1,false),
    reminderDays:[...reminders].sort((a,b)=>b-a)};
}
