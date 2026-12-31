export function kyrgyzLocalPhone(value:string|null|undefined):string|null {
 const digits=(value??"").trim().replace(/[+\s().-]/g,"");
 if(/^996\d{9}$/.test(digits))return "0"+digits.slice(3);
 if(/^0\d{9}$/.test(digits))return digits;
 return null;
}
