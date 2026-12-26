export async function pageRequest<T>(url:string,csrf?:string,body?:unknown):Promise<T>{
 const response=await fetch(url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','x-omnidocs-token':csrf??''},body:JSON.stringify(body)});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'Unable to open this page.');
 return data;
}
