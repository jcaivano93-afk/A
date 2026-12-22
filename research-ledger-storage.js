'use strict';
const crypto=require('node:crypto');
const {validate}=require('./research-ledger');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function pathname(ref){
  if(!ref || !/^[a-f0-9]{64}$/.test(ref.sha256||'') || !Number.isSafeInteger(ref.bytes) || ref.bytes<1) throw Error('invalid ledger reference');
  return 'gridiron-edge/research-ledger/'+ref.sha256+'.json';
}
async function upload(record,{put,token}){
  validate(record);
  if(!token) throw Error('missing storage token');
  const body=Buffer.from(JSON.stringify(record));
  const ref={sha256:hash(body),bytes:body.length};
  await put(pathname(ref),body,{access:'private',token,addRandomSuffix:false,allowOverwrite:false,contentType:'application/json'});
  return ref;
}
async function restore(ref,{get,token}){
  const key=pathname(ref);
  if(!token) throw Error('missing storage token');
  const result=await get(key,{access:'private',token,useCache:false});
  if(!result || result.statusCode!==200 || !result.stream) throw Error('ledger object unavailable');
  const body=Buffer.from(await new Response(result.stream).arrayBuffer());
  if(body.length!==ref.bytes || hash(body)!==ref.sha256) throw Error('ledger object integrity mismatch');
  const record=JSON.parse(body.toString('utf8'));
  validate(record);
  return record;
}
module.exports={upload,restore,pathname};
