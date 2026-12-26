const app = document.getElementById('app');
const userBox = document.getElementById('user');
let user = null;

const VERDICT = { in_scope: 'Sesuai kontrak', out_of_scope: 'Di luar kontrak', unclear: 'Perlu diperjelas' };
const STATUS = { new: 'Belum dianalisis', analyzed: 'Menunggu persetujuan', approved: 'Disetujui', rejected: 'Ditolak' };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Teks bertanda *bintang* ditampilkan miring (untuk istilah asing).
const miring = (v) => esc(v).replace(/\*([^*\n]+)\*/g, '<i>$1</i>');
const rupiah = (v) => 'Rp' + Number(v || 0).toLocaleString('id-ID');
const parseRupiah = (v) => Number(String(v ?? '').replace(/\D/g, '')) || 0;
const dateTime = (v) => new Date(v).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
const badge = (key, label) => `<span class="badge ${esc(key)}">${esc(label)}</span>`;

let toastTimer;
function toast(message, isError) {
  const el = document.getElementById('toast');
  el.innerHTML = miring(message);
  el.className = isError ? 'error' : '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.textContent = ''; }, 5000);
}

function confirmAction(message, { title = 'Konfirmasi tindakan', confirmText = 'Lanjutkan', danger = false } = {}) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = `confirm-dialog${danger ? ' is-danger' : ''}`;
    dialog.setAttribute('aria-labelledby', 'confirm-title');
    dialog.setAttribute('aria-describedby', 'confirm-message');
    dialog.innerHTML = `
      <div class="confirm-mark" aria-hidden="true">${danger ? '!' : '?'}</div>
      <h2 id="confirm-title"></h2>
      <p id="confirm-message"></p>
      <div class="confirm-actions">
        <button type="button" class="alt" data-confirm-cancel>Batal</button>
        <button type="button" data-confirm-accept></button>
      </div>`;
    dialog.querySelector('#confirm-title').textContent = title;
    dialog.querySelector('#confirm-message').textContent = message;
    const acceptButton = dialog.querySelector('[data-confirm-accept]');
    acceptButton.textContent = confirmText;
    if (danger) acceptButton.classList.add('danger');

    let settled = false;
    const finish = (accepted) => {
      if (settled) return;
      settled = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(accepted);
    };
    dialog.querySelector('[data-confirm-cancel]').onclick = () => finish(false);
    acceptButton.onclick = () => finish(true);
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(false); });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) finish(false);
    });
    dialog.addEventListener('close', () => finish(false), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  });
}

async function api(url, method = 'GET', body) {
  const isForm = body instanceof FormData;
  const response = await fetch('/api' + url, {
    method,
    headers: body && !isForm ? { 'Content-Type': 'application/json' } : {},
    body: body && !isForm ? JSON.stringify(body) : body
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && user) { user = null; route(); }
    throw new Error(data.error || 'Permintaan tidak dapat diproses.');
  }
  return data;
}

// Jalankan aksi dengan tombol dinonaktifkan supaya tidak terkirim dua kali.
async function run(button, action) {
  if (button) { button.disabled = true; button.classList.add('busy'); }
  try { await action(); }
  catch (error) { toast(error.message, true); }
  finally { if (button) { button.disabled = false; button.classList.remove('busy'); } }
}

function onSubmit(id, handler) {
  document.getElementById(id).addEventListener('submit', (event) => {
    event.preventDefault();
    run(event.submitter, () => handler(event.target, event.submitter));
  });
}

// Menambahkan titik ribuan saat angka diketik, tanpa memindahkan kursor.
function bindMoney(input) {
  input.addEventListener('input', () => {
    const before = (input.value.slice(0, input.selectionStart).match(/\d/g) || []).length;
    const digits = input.value.replace(/\D/g, '').slice(0, 13);
    input.value = digits ? Number(digits).toLocaleString('id-ID') : '';
    let position = 0;
    for (let count = 0; position < input.value.length && count < before; position++) if (/\d/.test(input.value[position])) count++;
    input.setSelectionRange(position, position);
  });
}
const moneyField = (label, name, extra = '') => `<label>${label}<span class="currency-input"><span aria-hidden="true">Rp</span><input name="${name}" type="text" inputmode="numeric" autocomplete="off" placeholder="0" ${extra}></span></label>`;

function authPage(register) {
  app.innerHTML = `
    <div class="card narrow">
      <h1>${register ? 'Daftar akun' : 'Masuk'}</h1>
      <p class="muted">Kelola dan awasi kesepakatan proyek agar terhindar dari perluasan lingkup pekerjaan (<i>scope creep</i>).</p>
      <form id="auth">
        ${register ? '<label>Nama<input name="name" required maxlength="120"></label>' : ''}
        <label><i>Email</i><input name="email" type="email" required></label>
        <label>Kata sandi<input name="password" type="password" required minlength="${register ? 8 : 1}"></label>
        <button>${register ? 'Daftar' : 'Masuk'}</button>
        <button type="button" class="alt" id="switch">${register ? 'Sudah memiliki akun' : 'Buat akun baru'}</button>
      </form>
    </div>`;
  document.getElementById('switch').onclick = () => authPage(!register);
  onSubmit('auth', async (form) => {
    const data = await api(register ? '/auth/register' : '/auth/login', 'POST', Object.fromEntries(new FormData(form)));
    user = data.user;
    await route();
  });
}

async function aiNotice() {
  const ai = await api('/ai-status');
  if (ai.mode === 'demo') return '<div class="notice"><b>Mode simulasi:</b> layanan kecerdasan artifisial belum diatur sehingga hasil ini bukan analisis sebenarnya. Isilah <code>AI_API_KEY</code> pada berkas <code>.env</code>.</div>';
  if (ai.mode === 'off') return '<div class="notice">Layanan kecerdasan artifisial belum diatur sehingga analisis tidak dapat dijalankan.</div>';
  return '';
}

async function homePage() {
  const [{ projects }, notice] = await Promise.all([api('/projects'), aiNotice()]);
  app.innerHTML = `${notice}
    <h1>Proyek</h1>
    ${projects.map((p) => `
      <a class="card" href="#/project/${p.id}">
        <b>${esc(p.name)}</b>
        <div class="muted">${esc(p.client_name)} · ${p.total_requests} permintaan · ${p.open_requests} belum diputuskan</div>
      </a>`).join('') || '<p class="muted">Belum ada proyek. Tambahkan di bawah.</p>'}
    <ol class="steps"><li>Tambahkan proyek dan kontraknya</li><li>Catat permintaan klien</li><li>Periksa hasil, lalu putuskan</li></ol>
    <h2>Tambah proyek</h2>
    <form id="project" class="card">
      <div class="grid">
        <label>Nama proyek<input name="name" required maxlength="180"></label>
        <label>Nama klien<input name="client_name" required maxlength="160"></label>
        ${moneyField('Nilai kontrak', 'contract_value')}
        ${moneyField('Tarif per jam', 'hourly_rate', 'required')}
        <label>Durasi (hari)<input name="duration_days" type="number" min="0" max="3650" step="1"></label>
      </div>
      <h3>Kontrak proyek</h3>
      <details class="notice">
        <summary>Apa saja isi kontrak?</summary>
        <ul>
          <li><b>Para pihak:</b> identitas penyedia jasa dan klien.</li>
          <li><b>Ruang lingkup:</b> pekerjaan yang dikerjakan dan yang <b>tidak</b> termasuk.</li>
          <li><b>Hasil dan revisi:</b> barang atau berkas yang diserahkan serta batas revisi.</li>
          <li><b>Waktu dan biaya:</b> durasi, nilai kontrak, cara pembayaran, dan tarif tambahan.</li>
          <li><b>Aturan perubahan:</b> cara mengajukan dan menyetujui pekerjaan tambahan.</li>
          <li><b>Ketentuan lain:</b> kewajiban klien, garansi, hak cipta, kerahasiaan, dan penyelesaian perselisihan.</li>
        </ul>
      </details>
      <p class="muted">Pilih salah satu: unggah berkas atau tulis secara manual. Jika keduanya diisi, berkas yang digunakan.</p>
      <label>Unggah kontrak (PDF, DOCX, atau TXT; paling besar 4 MB)
        <span class="file"><span class="pick">Pilih berkas</span> <span id="filename">Belum ada berkas dipilih</span></span>
        <input class="hidden-file" name="contract" type="file" accept=".pdf,.docx,.txt"></label>
      <div class="row">
        <button type="button" class="alt" id="template">Gunakan templat kontrak</button>
        <a href="/templat-kontrak.txt" download>Unduh templat</a>
      </div>
      <label>Isi kontrak (manual)<textarea name="contract_text" rows="14" placeholder="Tempel atau tulis isi kontrak di sini."></textarea></label>
      <p class="muted">Ganti semua bagian dalam kurung siku, misalnya [ALAMAT], dan sesuaikan isinya dengan kesepakatan.</p>
      <button>Simpan proyek</button>
    </form>`;
  const projectForm = document.getElementById('project');
  bindMoney(projectForm.contract_value);
  bindMoney(projectForm.hourly_rate);
  projectForm.contract.onchange = () => {
    document.getElementById('filename').textContent = projectForm.contract.files[0]?.name || 'Belum ada berkas dipilih';
  };
  const templateButton = document.getElementById('template');
  templateButton.onclick = () => run(templateButton, async () => {
    const field = projectForm.contract_text;
    if (field.value.trim() && !await confirmAction('Ganti isi kontrak yang sudah ditulis dengan templat?', {
      title: 'Ganti isi kontrak?', confirmText: 'Gunakan templat'
    })) return;
    const response = await fetch('/templat-kontrak.txt');
    if (!response.ok) throw new Error('Templat tidak dapat dimuat.');
    // Isian formulir yang sudah ada langsung dimasukkan ke templat.
    const values = {
      'NAMA PROYEK': projectForm.elements.name.value.trim(),
      'NAMA KLIEN': projectForm.client_name.value.trim(),
      'DURASI': projectForm.duration_days.value,
      'NILAI KONTRAK': projectForm.contract_value.value && rupiah(parseRupiah(projectForm.contract_value.value)),
      'TARIF PER JAM': projectForm.hourly_rate.value && rupiah(parseRupiah(projectForm.hourly_rate.value))
    };
    field.value = (await response.text()).replace(/\[([^\]]+)\]/g, (all, key) => values[key] || all);
  });

  onSubmit('project', async (form) => {
    if (!form.contract.files.length && /\[[^\]]*[A-Z]{3}[^\]]*\]/.test(form.contract_text.value)
      && !await confirmAction('Masih ada bagian dalam kurung siku yang belum diisi. Tetap simpan?', {
        title: 'Kontrak belum lengkap', confirmText: 'Tetap simpan'
      })) return;
    const data = new FormData(form);
    if (!form.contract.files.length) data.delete('contract');
    for (const key of ['contract_value', 'hourly_rate']) data.set(key, parseRupiah(data.get(key)));
    const { id } = await api('/projects', 'POST', data);
    location.hash = `#/project/${id}`;
  });
}

function requestCard(r) {
  const head = `
    <div class="row between">
      <b>Permintaan #${r.id}</b>
      <span>${r.verdict ? badge(r.verdict, VERDICT[r.verdict]) : ''} ${badge(r.status, STATUS[r.status])}</span>
    </div>
    <p class="wrap">${esc(r.request_text)}</p>`;

  if (r.status === 'new') return `<div class="card">${head}<button data-analyze="${r.id}">Analisis</button></div>`;

  const analysis = `
    ${r.ai_source === 'SIMULASI' ? '<div class="notice">Hasil simulasi, bukan analisis kecerdasan artifisial.</div>' : ''}
    <p class="wrap"><b>Alasan:</b> ${miring(r.reason)}</p>
    ${r.contract_evidence ? `<p class="wrap"><b>Bagian kontrak:</b> “${esc(r.contract_evidence)}”</p>` : ''}
    <p class="wrap"><b>Rekomendasi:</b> ${miring(r.recommendation)}</p>
    ${r.estimate_detail ? `<p><b>Dasar estimasi</b> <span class="muted">(perkiraan kecerdasan artifisial, mohon diperiksa)</span></p><div class="wrap">${miring(r.estimate_detail)}</div>` : ''}`;

  if (r.status !== 'analyzed') {
    return `<div class="card">${head}${analysis}
      <p><b>Tambahan:</b> ${Number(r.extra_hours)} jam · ${r.extra_days} hari · ${rupiah(r.extra_cost)}</p>
      <details><summary>Draf pesan untuk klien</summary><pre>${esc(r.draft_message)}</pre></details>
      <p class="muted">${STATUS[r.status]} pada ${dateTime(r.decided_at)}${r.decision_note ? ' · ' + esc(r.decision_note) : ''}</p>
    </div>`;
  }

  return `<div class="card">${head}${analysis}
    <form data-decision="${r.id}">
      <label>Kesimpulan (boleh Anda koreksi)
        <select name="verdict">${Object.entries(VERDICT).map(([k, v]) => `<option value="${k}" ${k === r.verdict ? 'selected' : ''}>${v}</option>`).join('')}</select>
      </label>
      <div class="grid">
        <label>Jam tambahan<input name="extra_hours" type="number" min="0" step="0.01" value="${Number(r.extra_hours)}"></label>
        <label>Tambahan waktu (hari)<input name="extra_days" type="number" min="0" step="1" value="${r.extra_days}"></label>
        <label>Biaya tambahan
          <span class="currency-input"><span aria-hidden="true">Rp</span><input name="extra_cost" type="text" inputmode="numeric" autocomplete="off" value="${Number(r.extra_cost).toLocaleString('id-ID')}"></span>
        </label>
      </div>
      <p class="muted">Biaya, jam, dan hari hanya dihitung jika kesimpulannya "Di luar kontrak".</p>
      <label>Draf pesan untuk klien<textarea name="draft_message" rows="7">${esc(r.draft_message)}</textarea></label>
      <label>Catatan keputusan (opsional)<input name="decision_note" maxlength="500" value="${esc(r.decision_note)}"></label>
      <div class="row">
        <button class="ok" value="approve">Setujui</button>
        <button class="danger" value="reject">Tolak</button>
        <button class="alt" value="save">Simpan koreksi</button>
        <button type="button" class="alt" data-copy>Salin draf</button>
        <button type="button" class="alt" data-analyze="${r.id}">Analisis ulang</button>
      </div>
    </form>
  </div>`;
}

async function projectPage(id) {
  const [{ project, requests, logs, totals }, notice] = await Promise.all([api(`/projects/${id}`), aiNotice()]);
  app.innerHTML = `${notice}
    <a href="#/">← Semua proyek</a>
    <h1>${esc(project.name)}</h1>
    <p class="muted">Klien: ${esc(project.client_name)} · Tarif ${rupiah(project.hourly_rate)}/jam</p>
    <div class="grid">
      <div class="card">Nilai proyek<b>${rupiah(totals.value)}</b><span class="muted">tambahan ${rupiah(totals.extra_cost)}</span></div>
      <div class="card">Durasi<b>${totals.duration} hari</b><span class="muted">tambahan ${totals.extra_days} hari</span></div>
      <div class="card">Jam tambahan<b>${totals.extra_hours} jam</b><span class="muted">dari perubahan disetujui</span></div>
    </div>
    <h2>Kontrak</h2>
    <details class="card"><summary>Lihat isi kontrak ${project.contract_filename ? '(' + esc(project.contract_filename) + ')' : ''}</summary><pre>${esc(project.contract_text)}</pre></details>
    <h2>Permintaan tambahan dari klien</h2>
    <form id="request" class="card">
      <label>Tulis atau tempel permintaan klien<textarea name="request_text" rows="3" required maxlength="5000"></textarea></label>
      <div class="chips"><span class="muted">Coba contoh:</span><button type="button" class="chip">Rapikan tampilan di ponsel</button><button type="button" class="chip">Tambahkan pembayaran daring</button><button type="button" class="chip">Buat situs lebih menarik</button></div>
      <p class="muted" id="counter">0/5000 karakter</p>
      <button>Simpan &amp; analisis</button>
    </form>
    ${requests.map(requestCard).join('')}
    <h2>Riwayat aktivitas</h2>
    <div class="card"><ul>${logs.map((l) => `<li>${miring(l.message)} <span class="muted">${dateTime(l.created_at)}</span></li>`).join('')}</ul></div>
    <button class="danger" id="delete">Hapus proyek</button>`;

  const refresh = () => projectPage(id);
  const analyze = async (requestId) => {
    toast('Menganalisis…');
    await api(`/requests/${requestId}/analyze`, 'POST');
    toast('Analisis selesai. Periksa hasilnya sebelum menyetujui.');
  };

  const requestField = document.getElementById('request').elements.request_text;
  requestField.oninput = () => { document.getElementById('counter').textContent = `${requestField.value.length}/5000 karakter`; };
  app.querySelectorAll('.chip').forEach((chip) => {
    chip.onclick = () => { requestField.value = chip.textContent; requestField.oninput(); requestField.focus(); };
  });

  onSubmit('request', async (form) => {
    const { id: requestId } = await api(`/projects/${id}/requests`, 'POST', Object.fromEntries(new FormData(form)));
    try { await analyze(requestId); }
    finally { await refresh(); }
  });

  app.querySelectorAll('[data-analyze]').forEach((button) => {
    button.onclick = () => run(button, async () => { await analyze(button.dataset.analyze); await refresh(); });
  });

  app.querySelectorAll('[data-decision]').forEach((form) => {
    bindMoney(form.extra_cost);
    // Hitung ulang biaya saat jam diubah.
    form.extra_hours.oninput = () => {
      form.extra_cost.value = Math.round(Number(form.extra_hours.value || 0) * project.hourly_rate).toLocaleString('id-ID');
    };
    form.querySelector('[data-copy]').onclick = () => run(null, async () => {
      await navigator.clipboard.writeText(form.draft_message.value);
      toast('Draf disalin.');
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const action = event.submitter.value;
      const question = { approve: 'Setujui perubahan ini? Keputusan tidak dapat dibatalkan.', reject: 'Tolak permintaan ini?' }[action];
      if (question && !await confirmAction(question, {
        title: action === 'approve' ? 'Setujui perubahan?' : 'Tolak permintaan?',
        confirmText: action === 'approve' ? 'Setujui' : 'Tolak',
        danger: action === 'reject'
      })) return;
      run(event.submitter, async () => {
        const values = Object.fromEntries(new FormData(form));
        values.extra_cost = parseRupiah(values.extra_cost);
        await api(`/requests/${form.dataset.decision}/decision`, 'POST', { ...values, action });
        toast('Tersimpan.');
        await refresh();
      });
    });
  });

  document.getElementById('delete').onclick = (event) => {
    run(event.target, async () => {
      if (!await confirmAction('Hapus proyek beserta seluruh permintaannya?', {
        title: 'Hapus proyek?', confirmText: 'Hapus proyek', danger: true
      })) return;
      await api(`/projects/${id}`, 'DELETE');
      location.hash = '#/';
    });
  };
}

async function route() {
  userBox.innerHTML = user ? `<span class="muted">${esc(user.name)}</span> <button class="alt" id="logout">Keluar</button>` : '';
  if (!user) return authPage(false);
  document.getElementById('logout').onclick = () => run(null, async () => {
    await api('/auth/logout', 'POST');
    user = null;
    location.hash = '#/';
    await route();
  });
  const match = location.hash.match(/^#\/project\/(\d+)$/);
  try { await (match ? projectPage(match[1]) : homePage()); }
  catch (error) { toast(error.message, true); app.innerHTML = '<a href="#/">← Kembali</a>'; }
}

window.addEventListener('hashchange', route);
api('/auth/me').then((data) => { user = data.user; route(); }).catch((error) => { app.innerHTML = miring(error.message); });
