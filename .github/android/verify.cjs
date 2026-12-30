// Shared by the read-only GitHub verification job and the backup signing station.
const {execFileSync}=require('node:child_process')
const fs=require('node:fs')
const {createHash}=require('node:crypto')
const {bundleFromJSON}=require('@sigstore/bundle')
const {TrustedRoot}=require('@sigstore/protobuf-specs')
const {Verifier,toSignedEntity,toTrustMaterial}=require('@sigstore/verify')
const assert=require('node:assert/strict')
const repo='https://github.com/Fradiqueland/teledisk'
const workflow='.github/workflows/android-components.yml'
const branch='refs/heads/main'
const git=(...args)=>execFileSync('git',args,{maxBuffer:96*1024*1024})
const blob=name=>git('cat-file','blob','refs/remotes/origin/input:'+name)
const hash=data=>createHash('sha256').update(data).digest('hex')
const payload=blob('channel.json')
const signed=bundleFromJSON(JSON.parse(blob('proof.json')))
const verifier=new Verifier(toTrustMaterial(TrustedRoot.fromJSON(require('./sigstore-root.json'))))
const {identity}=verifier.verify(toSignedEntity(signed),{extensions:{issuer:'https://token.actions.githubusercontent.com'}})
assert.equal(identity.subjectAlternativeName,repo+'/'+workflow+'@'+branch)
const envelope=signed.content.dsseEnvelope
assert.equal(envelope.payloadType,'application/vnd.in-toto+json')
const stmt=JSON.parse(envelope.payload)
assert.equal(stmt._type,'https://in-toto.io/Statement/v1')
assert.equal(stmt.predicateType,'https://slsa.dev/provenance/v1')
assert.equal(stmt.subject.length,1)
assert.equal(stmt.subject[0].name,'channel.json')
assert.equal(stmt.subject[0].digest.sha256,hash(payload))
if(process.env.EXPECTED_INVOCATION)
  assert.equal(stmt.predicate.runDetails.metadata.invocationId,process.env.EXPECTED_INVOCATION)
const def=stmt.predicate.buildDefinition
const wf=def.externalParameters.workflow,github=def.internalParameters.github
assert.equal(wf.repository,repo)
assert.equal(wf.path,workflow)
assert.equal(wf.ref,branch)
assert.equal(github.repository_id,'1495009705')
assert.equal(github.runner_environment,'github-hosted')
assert(['schedule','workflow_dispatch','push'].includes(github.event_name))
const data=JSON.parse(payload)
assert.match(data.source,/^[a-f0-9]{40}$/)
assert.match(data.previous,/^[a-f0-9]{64}$/)
assert(def.resolvedDependencies.some(d=>d.digest?.gitCommit===data.source))
const baseline=fs.readFileSync('baseline.txt','utf8').trim()
assert.match(baseline,/^[a-f0-9]{40}$/)
// Only this reviewed builder restores the pinned 0.8.0 Web sources before npm resolution.
// Original attestations must still match both complete source trees.
const builder='.github/scripts/android_build.py'
const isolated=git('rev-parse',data.source+':'+builder).toString().trim()==='21cbe02f889e758dc64ba7940fc9876059a2f774'
const required=isolated?[]:[builder,'TeleDiskWeb']
for(const path of [workflow,...required,'TeleDiskAndroid','TeleDisk/NOTICE.txt']){
  assert.deepEqual(git('rev-parse',data.source+':'+path),git('rev-parse',baseline+':'+path))
}
const apk=blob('unsigned.apk')
assert.equal(hash(apk),data.apk)
assert.equal(hash(blob('package-lock.json')),data.lock)
assert.equal(hash(blob('build.gradle')),data.gradle)
fs.writeFileSync('unsigned.apk',apk)
fs.writeFileSync('previous.txt',data.previous)
fs.writeFileSync('channel.json',payload)
fs.writeFileSync('proof.json',blob('proof.json'))
console.log('Verified tested input',data.source,data.apk)
