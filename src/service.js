'use strict'
/**
 * [EN]    CAdES (CMS) signing — Cloud HSM / PSC (one-step).
 *         Cloud credentials (credentialId + SAD) + signaturePackaging for CMS format.
 * [PT-BR] Assinatura CAdES (CMS) — Cloud HSM / PSC (passo único).
 *         Credenciais de nuvem (credentialId + SAD) + signaturePackaging para formato CMS.
 */
const fs   = require('fs')
const path = require('path')
const JSZip = require('jszip')

async function signCmsCloud({ authorization, baseUrl, credentialId, sad, files, sigParams = {} }) {
  const form = new FormData()
  files.forEach(({ buffer, filename }, i) => form.append(`document[${i}]`, new Blob([buffer]), filename))

  form.append('credentialId', credentialId)
  form.append('sad', sad)
  const add = (k, v) => { if (v !== undefined && v !== null && v !== '') form.append(k, String(v)) }
  add('profile', sigParams.profile); add('hashAlgorithm', sigParams.hashAlgorithm)
  add('policyVersion', sigParams.policyVersion); add('signaturePackaging', sigParams.signaturePackaging)
  add('encapsulatedTimestampConfig', sigParams.encapsulatedTimestampConfig)
  add('documentInfoMetadata', sigParams.documentInfoMetadata)

  const resp = await fetch(`${baseUrl.replace(/\/$/, '')}/solidsign/dsig/cms/sign-hsm-cloud`, {
    method: 'POST',
    headers: { Authorization: authorization },
    body: form,
  })
  if (!resp.ok) { console.error(`SolidSign error ${resp.status}: ${await resp.text()}`); return null }

  const signResp = await resp.json()
  return downloadAndZip(signResp, files.map(f => f.filename), authorization)
}

async function signBatch() {
  const inputPath  = process.env.SOLIDSIGN_BATCH_INPUT_PATH ?? ''
  const outputPath = process.env.SOLIDSIGN_BATCH_OUTPUT_PATH ?? ''
  const allFiles   = fs.readdirSync(inputPath)

  if (!allFiles.length) { console.log(`No files found in ${inputPath}`); return null }
  console.log(`Found ${allFiles.length} files for cloud processing.`)

  const files = allFiles.map(f => ({ buffer: fs.readFileSync(path.join(inputPath, f)), filename: f }))

  const zipBuf = await signCmsCloud({
    authorization: process.env.SOLIDSIGN_AUTHORIZATION,
    baseUrl:       process.env.SOLIDSIGN_BASE_URL,
    credentialId:  process.env.SOLIDSIGN_CREDENTIAL_ID,
    sad:           process.env.SOLIDSIGN_SAD,
    files,
    sigParams: {
      profile:            process.env.SOLIDSIGN_PROFILE,
      hashAlgorithm:      process.env.SOLIDSIGN_HASH_ALGORITHM,
      policyVersion:      process.env.SOLIDSIGN_POLICY_VERSION,
      signaturePackaging: process.env.SOLIDSIGN_SIGNATURE_PACKAGING,
    },
  })
  if (!zipBuf) return null

  if (!fs.existsSync(outputPath)) fs.mkdirSync(outputPath, { recursive: true })
  const outPath = path.join(outputPath, `signed_cms_cloud_${Date.now()}.zip`)
  fs.writeFileSync(outPath, zipBuf)
  console.log(`CAdES Cloud signing complete. Output: ${outPath}`)
  return outPath
}

async function downloadAndZip(signResp, originalNames, auth) {
  const zip = new JSZip()
  for (let i = 0; i < signResp.documents.length; i++) {
    const selfLink = signResp.documents[i]._links?.self || (signResp.documents[i].links || []).find(l => l.rel === 'self')
    if (!selfLink) continue
    const dlResp = await fetch(selfLink.href, { headers: { Authorization: auth } })
    if (!dlResp.ok) continue
    zip.file(`signed_${originalNames[i]}`, Buffer.from(await dlResp.arrayBuffer()))
  }
  return zip.generateAsync({ type: 'nodebuffer' })
}

module.exports = { signCmsCloud, signBatch }
