'use strict';
// This trust boundary is separate from application releases signed by the maintainer.
const crypto=require('node:crypto');
const {bundleFromJSON}=require('@sigstore/bundle');
const {TrustedRoot}=require('@sigstore/protobuf-specs');
const {Verifier,toSignedEntity,toTrustMaterial}=require('@sigstore/verify');
const repo='https://github.com/Fradiqueland/teledisk';
const base=repo+'/releases/download/desktop-latest/';
const workflow='.github/workflows/components.yml';
const branch='refs/heads/main';
const targets={'win32-x64':'Setup.exe','win32-x64-portable':'Setup.exe','linux-x64':'Linux-x64.zip',
 'darwin-x64':'macOS-Intel.zip','darwin-arm64':'macOS-Apple-Silicon.zip'};
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
function attest({payload,bundle}){
 if(typeof payload!=='string'||payload.length>131072)throw Error('Invalid component metadata');
 const signed=bundleFromJSON(bundle);
 const verifier=new Verifier(toTrustMaterial(TrustedRoot.fromJSON(require('./sigstore-root.json'))));
 const {identity}=verifier.verify(toSignedEntity(signed),{extensions:{issuer:'https://token.actions.githubusercontent.com'}});
 if(identity?.subjectAlternativeName!==repo+'/'+workflow+'@'+branch)throw Error('Unexpected signing workflow');
 const envelope=signed.content.dsseEnvelope;
 if(envelope?.payloadType!=='application/vnd.in-toto+json')throw Error('Missing component attestation');
 const stmt=JSON.parse(envelope.payload.toString('utf8'));
 const def=stmt.predicate?.buildDefinition,wf=def?.externalParameters?.workflow,github=def?.internalParameters?.github;
 if(stmt._type!=='https://in-toto.io/Statement/v1'||stmt.predicateType!=='https://slsa.dev/provenance/v1'||
    stmt.subject?.length!==1||stmt.subject[0].name!=='channel.json'||stmt.subject[0].digest?.sha256!==hash(payload)||
    wf?.repository!==repo||wf.path!==workflow||wf.ref!==branch||github?.repository_id!=='1495009705'||
    github.runner_environment!=='github-hosted'||!['schedule','workflow_dispatch','push'].includes(github.event_name))
   throw Error('Untrusted component provenance');
 return JSON.parse(payload);
}
function select(data,target,version,installed){
 const {revision,components,files}=data;
 if(data.type!=='teledisk-components-v1'||data.version!==version||!Object.hasOwn(targets,target)||
    !Number.isInteger(revision)||revision<1||revision>65534||!digest(data.history)||
    ![...Object.values(targets),'Windows-x64.zip'].every(s=>digest(files?.[s]))||
    !components||!['Electron','rclone','WinFsp','teleproto','big-integer','qrcode'].every(k=>components[k])||
    Object.keys(components).length>1024||Object.entries(components).some(([k,v])=>
      !/^[@A-Za-z0-9._/-]{1,180}$/.test(k)||typeof v!=='string'||!/^\d+[.]\d+[.]\d+([.]\d+)?$/.test(v)))
   throw Error('Invalid component revision');
 if(revision<=installed)return null;
 const suffix=targets[target],inventory={...components};
 if(!target.startsWith('win32-'))delete inventory.WinFsp;
 return {version,revision,target,components:inventory,sha256:files[suffix],
  url:base+'TeleDisk-'+version+'-r'+revision+'-'+suffix};
}
function verified(proof,target,version,installed){
 const item=select(attest(proof),target,version,installed);
 return item&&{...item,proof,signature:hash(proof.payload)};
}
module.exports={attest,verified,select,base};
