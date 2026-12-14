import {SearchInput} from './SearchInput';

export function SearchBar({value,onChange,placeholder='Search…',className=''}:{
  value:string;onChange:(value:string)=>void;placeholder?:string;className?:string;
}) {
  return <SearchInput value={value} onChange={onChange} label={placeholder} placeholder={placeholder} className={className}/>;
}
