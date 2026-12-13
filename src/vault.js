import QRCode from 'qrcode'
import { seal, open, parseBox } from './vault-core.js'

const $ = (id) => document.getElementById(id)

function showError(id, msg) {
  const el = $(id)
  el.textContent = msg || ''
  el.hidden = !msg
}

function download(name, text, type = 'text/plain') {
  const blob = new Blob([text], { type })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text)
    const old = button.textContent
    button.textContent = 'COPIED'
    setTimeout(() => (button.textContent = old), 1400)
  } catch (e) {
    button.textContent = 'COPY FAILED'
  }
}

// ------------------------------------------------------------------ tabs

function setTab(name) {
  for (const t of ['seal', 'open']) {
    $('tab-' + t).setAttribute('aria-selected', String(t === name))
    $('panel-' + t).hidden = t !== name
  }
}

// ------------------------------------------------------------------ seal

function shareCard(code, index, total, threshold, boxId) {
  const card = document.createElement('div')
  card.className = 'share'
  const head = document.createElement('div')
  head.className = 'share-head'
  head.innerHTML = '<span class="label">SHARE ' + (index + 1) + ' OF ' + total + '</span><span class="label">BOX ' + boxId + '</span>'
  const img = document.createElement('img')
  img.alt = 'QR code for share ' + (index + 1)
  img.width = 168
  img.height = 168
  QRCode.toDataURL(code, { errorCorrectionLevel: 'M', margin: 1, width: 336, color: { dark: '#050605', light: '#E9E5D9' } })
    .then((url) => (img.src = url))
    .catch(() => img.remove())
  const codeEl = document.createElement('code')
  codeEl.textContent = code
  const actions = document.createElement('div')
  actions.className = 'actions'
  const c = document.createElement('button')
  c.type = 'button'
  c.className = 'btn ghost'
  c.textContent = 'COPY'
  c.onclick = () => copy(code, c)
  const d = document.createElement('button')
  d.type = 'button'
  d.className = 'btn ghost'
  d.textContent = 'DOWNLOAD'
  d.onclick = () =>
    download(
      'vantum-share-' + boxId + '-' + (index + 1) + '.txt',
      'VANTUM VAULT SHARE ' + (index + 1) + ' OF ' + total + '\n' +
        'Box: ' + boxId + '\n' +
        'Any ' + threshold + ' shares plus the sealed box open the vault.\n' +
        'Keep this share apart from the others.\n\n' + code + '\n'
    )
  actions.append(c, d)
  card.append(head, img, codeEl, actions)
  return card
}

async function onSeal() {
  showError('seal-error', '')
  const secret = $('in-secret').value
  const pass = $('in-pass').value
  const pass2 = $('in-pass2').value
  const [threshold, shares] = $('in-split').value.split('-').map(Number)
  if (pass !== pass2) return showError('seal-error', 'The two passphrases do not match.')
  if (!$('in-ack').checked) return showError('seal-error', 'Tick the box to confirm you understand this is a beta.')

  const button = $('btn-seal')
  button.disabled = true
  button.textContent = 'SEALING…'
  try {
    const result = await seal(secret, { shares, threshold, passphrase: pass })
    $('in-secret').value = ''
    $('in-pass').value = ''
    $('in-pass2').value = ''
    renderSealed(result, threshold, shares)
  } catch (e) {
    showError('seal-error', e.message)
  } finally {
    button.disabled = false
    button.textContent = 'SEAL'
  }
}

function renderSealed({ box, shares }, threshold, total) {
  const json = JSON.stringify(box, null, 2)
  $('sealed-summary').textContent =
    'Box ' + box.id + ' · ' + threshold + ' of ' + total + ' shares to open' + (box.passphrase ? ' · passphrase set' : '')
  $('btn-box-download').onclick = () => download('vantum-sealed-box-' + box.id + '.json', json, 'application/json')
  $('btn-box-copy').onclick = () => copy(json, $('btn-box-copy'))
  const list = $('share-list')
  list.replaceChildren(...shares.map((code, i) => shareCard(code, i, total, threshold, box.id)))
  $('seal-form').hidden = true
  $('seal-result').hidden = false
  $('seal-result').scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function resetSeal() {
  $('share-list').replaceChildren()
  $('seal-result').hidden = true
  $('seal-form').hidden = false
  $('in-ack').checked = false
}

// ------------------------------------------------------------------ open

function addShareInput(value = '') {
  const wrap = $('share-inputs')
  const n = wrap.children.length + 1
  const label = document.createElement('label')
  label.className = 'label'
  label.textContent = 'SHARE ' + n
  const input = document.createElement('textarea')
  input.className = 'share-input mono'
  input.rows = 2
  input.placeholder = 'vantum1-…'
  input.spellcheck = false
  input.autocomplete = 'off'
  input.setAttribute('autocapitalize', 'off')
  input.value = value
  label.htmlFor = input.id = 'share-in-' + n
  const row = document.createElement('div')
  row.className = 'stack'
  row.append(label, input)
  wrap.appendChild(row)
}

async function readBoxFile(file) {
  const text = await file.text()
  try {
    parseBox(text)
    $('in-box').value = text
    showError('open-error', '')
  } catch (e) {
    showError('open-error', e.message)
  }
}

async function readShareFile(file) {
  const text = await file.text()
  const m = /vantum1-[0-9a-fA-F]{8}-[0-9a-fA-F\s-]+/.exec(text)
  if (!m) return showError('open-error', 'No share code found in ' + file.name + '.')
  const empty = Array.from(document.querySelectorAll('.share-input')).find((i) => !i.value.trim())
  if (empty) empty.value = m[0].trim()
  else addShareInput(m[0].trim())
}

async function onOpen() {
  showError('open-error', '')
  const button = $('btn-open')
  button.disabled = true
  button.textContent = 'OPENING…'
  try {
    const codes = Array.from(document.querySelectorAll('.share-input')).map((i) => i.value)
    const secret = await open($('in-box').value, codes, $('in-open-pass').value)
    $('opened-secret').value = secret
    $('open-result').hidden = false
    $('opened-secret').classList.add('blurred')
  } catch (e) {
    showError('open-error', e.message)
  } finally {
    button.disabled = false
    button.textContent = 'OPEN'
  }
}

function clearOpen() {
  $('opened-secret').value = ''
  $('open-result').hidden = true
  $('in-box').value = ''
  $('in-open-pass').value = ''
  $('share-inputs').replaceChildren()
  addShareInput()
  addShareInput()
}

// ------------------------------------------------------------------ wire

$('tab-seal').onclick = () => setTab('seal')
$('tab-open').onclick = () => setTab('open')
$('btn-seal').onclick = onSeal
$('btn-seal-again').onclick = resetSeal
$('btn-open').onclick = onOpen
$('btn-add-share').onclick = () => addShareInput()
$('btn-clear').onclick = clearOpen
$('btn-reveal').onclick = () => $('opened-secret').classList.toggle('blurred')
$('btn-copy-secret').onclick = () => copy($('opened-secret').value, $('btn-copy-secret'))
$('btn-toggle-secret').onclick = () => {
  const t = $('in-secret')
  const hidden = t.classList.toggle('masked')
  $('btn-toggle-secret').textContent = hidden ? 'SHOW' : 'HIDE'
}
$('file-box').onchange = (e) => e.target.files[0] && readBoxFile(e.target.files[0])
$('file-shares').onchange = (e) => Array.from(e.target.files).forEach(readShareFile)
addShareInput()
addShareInput()
setTab(location.hash === '#open' ? 'open' : 'seal')
document.documentElement.dataset.ready = 'true'
