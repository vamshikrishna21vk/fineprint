  /* ================= shared helpers ================= */
  const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const num = id => { const v = parseFloat($(id).value); return isFinite(v) ? v : 0; };
  const store = {
    get(k, d) { try { const v = localStorage.getItem('fp:' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('fp:' + k, JSON.stringify(v)); } catch (e) {} }
  };
  async function copyText(t, noteEl) {
    try { await navigator.clipboard.writeText(t); noteEl.innerHTML = '<span class="okmsg">Copied to clipboard.</span>'; }
    catch (e) { noteEl.innerHTML = `<textarea class="copybox" readonly>${esc(t)}</textarea>`; noteEl.querySelector('textarea').select(); }
  }
  function tryPrint(noteEl) {
    try { window.print(); } catch (e) { noteEl.textContent = 'Printing is not available in this preview. Open the site in your browser, or use Copy and paste into Word.'; }
  }
  function words(n) { // Indian number words, for amounts in agreements
    n = Math.round(n); if (!n) return 'Zero';
    const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const two = x => x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : '');
    const three = x => (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + (x % 100 ? two(x % 100) : '');
    const parts = []; const cr = Math.floor(n / 1e7), l = Math.floor(n / 1e5) % 100, th = Math.floor(n / 1e3) % 100, rest = n % 1000;
    if (cr) parts.push(three(cr) + ' Crore'); if (l) parts.push(two(l) + ' Lakh'); if (th) parts.push(two(th) + ' Thousand'); if (rest) parts.push(three(rest));
    return parts.join(' ');
  }

  /* ================= state data (indicative, 2026) ================= */
  const STATES = {
    MH: { name: 'Maharashtra', m: 6, f: 5, reg: 1, regCap: 30000, note: 'Includes 1% metro cess in Mumbai and most cities (5% + 1%). Women buying in their sole name get 1% off.',
      igr: 'https://igrmaharashtra.gov.in', rera: 'https://maharera.maharashtra.gov.in', rent: 'Every leave-and-licence agreement must be registered, whatever its length. Online e-registration with Aadhaar is available on the IGR portal.' },
    DL: { name: 'Delhi', m: 6, f: 4, reg: 1, note: 'Women 4%, joint ownership 5%.',
      igr: 'https://revenue.delhi.gov.in', rera: 'https://rera.delhi.gov.in', rent: 'Register if the lease is longer than 11 months. Registered rent agreements attract stamp duty of about 2% of the average annual rent.' },
    KA: { name: 'Karnataka', m: 5, f: 5, reg: 1, note: 'Rates differ for lower-value properties; check the guidance value on Kaveri.',
      igr: 'https://kaveri.karnataka.gov.in', rera: 'https://rera.karnataka.gov.in', rent: 'Register if the lease is longer than 11 months. Short agreements are usually done on low-value e-stamp paper.' },
    TN: { name: 'Tamil Nadu', m: 7, f: 7, reg: 1, note: 'Sources differ on the registration fee; confirm on TNREGINET.',
      igr: 'https://tnreginet.gov.in', rera: 'https://rera.tn.gov.in', rent: 'Tenancy agreements must be registered with the Rent Authority under the Tamil Nadu tenancy law, whatever the term. Stamp duty is about 1% of rent plus deposit.' },
    UP: { name: 'Uttar Pradesh', m: 7, f: 6, reg: 1, note: 'Women get a 1% concession (conditions apply).',
      igr: 'https://igrsup.gov.in', rera: 'https://www.up-rera.in', rent: 'Under the UP Urban Premises Tenancy Act, 2021, agreements longer than 11 months must be registered.' },
    TG: { name: 'Telangana', m: 4, f: 4, reg: 0.5, note: 'A transfer duty of about 1.5% may also apply in urban areas; confirm on the registration portal.',
      igr: 'https://registration.telangana.gov.in', rera: 'https://rera.telangana.gov.in', rent: 'Register if the lease is longer than 11 months.' },
    GJ: { name: 'Gujarat', m: 4.9, f: 4.9, reg: 1, regF: 0, note: 'Registration fee is waived for women buyers.',
      igr: 'https://garvi.gujarat.gov.in', rera: 'https://gujrera.gujarat.gov.in', rent: 'Register if the lease is longer than 11 months.' },
    KL: { name: 'Kerala', m: 8, f: 8, reg: 2, note: 'Among the highest rates in India.',
      igr: 'https://keralaregistration.gov.in', rera: 'https://rera.kerala.gov.in', rent: 'Register if the lease is longer than 11 months.' },
    OT: { name: 'Other state', m: 6, f: 5, reg: 1, note: 'Enter your state’s rates. Most states charge 4% to 8% stamp duty and about 1% registration.',
      igr: null, rera: null, rent: 'Register if the lease is longer than 11 months (Registration Act, 1908, Section 17). Your state may have extra rules.' }
  };
  const stateOpts = Object.entries(STATES).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('');

  /* ================= make an agreement ================= */
  const today = new Date();
  const nm = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  $('#m-start').value = `${nm.getFullYear()}-${String(nm.getMonth() + 1).padStart(2, '0')}-01`;
  function agreementText() {
    const v = id => $(id).value.trim();
    const rent = num('#m-rent'), dep = Math.round(num('#m-dep') * rent), lock = num('#m-lock'), notice = num('#m-notice');
    const start = $('#m-start').value ? new Date($('#m-start').value + 'T00:00:00') : today;
    const fmt = d => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    const end = new Date(start); end.setMonth(end.getMonth() + 11); end.setDate(end.getDate() - 1);
    const furn = { unfurnished: 'unfurnished', semi: 'semi-furnished', full: 'fully furnished' }[$('#m-furn').value];
    const owner = v('#m-owner') || 'the Owner', tenant = v('#m-tenant') || 'the Tenant';
    const C = [];
    C.push(['Term', `This agreement is for 11 months, from ${fmt(start)} to ${fmt(end)}. It may be renewed by a fresh written agreement signed by both parties.`]);
    C.push(['Rent', `The Tenant shall pay a monthly rent of Rs. ${rent.toLocaleString('en-IN')} (Rupees ${words(rent)} only) on or before the ${v('#m-due') || 5}th day of each month by bank transfer or UPI. The Owner shall give a receipt for every payment.`]);
    C.push(['Security deposit', `The Tenant has paid an interest-free refundable security deposit of Rs. ${dep.toLocaleString('en-IN')} (Rupees ${words(dep)} only). The Owner shall refund it within ${v('#m-refund') || 15} days of the Tenant handing over the keys, after deducting only unpaid rent, unpaid bills and the cost of damage beyond normal wear and tear, supported by bills.`]);
    C.push(['Maintenance and bills', `Electricity and water charges shall be paid by the Tenant as per actual bills. The monthly society maintenance shall be paid by the ${$('#m-maint').value === 'owner' ? 'Owner' : 'Tenant'}.`]);
    C.push(['Repairs', `Minor repairs costing up to Rs. ${num('#m-repair').toLocaleString('en-IN')} each shall be done by the Tenant. Major and structural repairs, plumbing, wiring and seepage shall be carried out by the Owner at his own cost within 7 days of being informed in writing.`]);
    C.push(['Lock-in and notice', (lock ? `Neither party shall end this agreement during the first ${lock} months, except for a breach of its terms. ` : '') + `After that, either party may end this agreement by giving ${notice} month's prior written notice to the other party.`]);
    C.push(['Rent on renewal', `On renewal, the rent may be increased by not more than ${num('#m-hike')}%, by mutual agreement of both parties in writing.`]);
    C.push(['Inspection', `The Owner may inspect the premises at a reasonable time after giving 24 hours' notice to the Tenant.`]);
    C.push(['Use', `The premises shall be used only for residential purposes by the Tenant and family. The Tenant may have guests in a reasonable manner.` + ($('#m-pets').checked ? ' Pets are allowed, provided they do not cause nuisance to neighbours.' : ' Pets may be kept only with the written consent of the Owner.')]);
    C.push(['Subletting', $('#m-sublet').checked ? 'The Tenant may sublet part of the premises only with the prior written consent of the Owner.' : 'The Tenant shall not sublet the premises.']);
    C.push(['Furnishing', `The premises are let ${furn}. The fittings and furniture are listed in Annexure A, signed by both parties at the time of handover.`]);
    C.push(['Breach', 'If either party breaks a term of this agreement, the other party shall give written notice, and the agreement may be ended only if the breach is not remedied within 15 days of that notice.']);
    if ($('#m-police').checked) C.push(['Police verification', 'The Owner shall complete the police verification of the Tenant as required in the city, and the Tenant shall provide ID proof and photographs for it.']);
    C.push(['Costs', 'The stamp duty and registration charges, if any, for this agreement shall be shared equally by the Owner and the Tenant.']);
    C.push(['Disputes', `This agreement shall be governed by the laws of India, and the courts at ${v('#m-city') || 'the place where the property is situated'} shall have jurisdiction.`]);
    const intro = `This Rental Agreement is made on ${fmt(today)} between ${owner} (the "Owner") and ${tenant} (the "Tenant") for the premises at ${v('#m-address') || '[address]'} (the "premises").`;
    return { title: 'RENTAL AGREEMENT', intro, clauses: C, owner, tenant };
  }
  function renderMake() {
    const ag = agreementText();
    $('#makeDoc').innerHTML = `<h3>${ag.title}</h3><p>${esc(ag.intro)}</p>` + ag.clauses.map(([h, t], i) => `<p><b>${i + 1}. ${esc(h)}:</b> ${esc(t)}</p>`).join('') +
      `<p>Signed by both parties on the date written above.</p><div class="sig"><div>Owner: ${esc(ag.owner)}</div><div>Tenant: ${esc(ag.tenant)}</div><div>Witness 1</div><div>Witness 2</div></div>`;
    const text = makePlain(ag);
    const R = FP.analyse(text, model);
    const pill = $('#makeScore'); pill.className = 'pill ' + R.verdict.level;
    pill.textContent = `${R.verdict.text} · risk ${R.docScore}/100`;
    const dep = num('#m-dep');
    $('#makeNote').textContent = dep > 2 ? 'Note: the Model Tenancy Act, 2021 caps residential deposits at two months’ rent in states that have adopted it.' : '';
  }
  const makePlain = ag => `${ag.title}\n\n${ag.intro}\n\n` + ag.clauses.map(([h, t], i) => `${i + 1}. ${h}: ${t}`).join('\n\n') + `\n\nOwner: ${ag.owner}\nTenant: ${ag.tenant}\nWitness 1:\nWitness 2:`;
  $('#makeForm').addEventListener('input', renderMake);
  $('#makeForm').addEventListener('submit', e => e.preventDefault());
  $('#makeCopy').addEventListener('click', () => copyText(makePlain(agreementText()), $('#makeNote')));
  $('#makePrint').addEventListener('click', () => tryPrint($('#makeNote')));
  $('#makeCheck').addEventListener('click', () => {
    const t = makePlain(agreementText());
    $('#pasteText').value = t; $('#tab-read').click(); checkText(t, 'Your new agreement');
  });

  /* ================= registration portals ================= */
  $('#regState').innerHTML = stateOpts;
  function renderReg() {
    const st = STATES[$('#regState').value];
    const link = (u, t) => u ? `<a href="${u}" target="_blank" rel="noopener">${esc(t || u.replace(/^https?:\/\/(www\.)?/, ''))}</a>` : 'Search "<i>your state</i> IGR" or "<i>your state</i> RERA"';
    $('#regInfo').innerHTML = `<div class="box"><b>Renting</b>${esc(st.rent)}</div>
      <div class="box"><b>Stamps &amp; registration portal</b>${link(st.igr)}<br><small class="note">Stamp duty calculator, e-stamping, appointments</small></div>
      <div class="box"><b>RERA (new flats and builders)</b>${link(st.rera)}<br><small class="note">Check a project before paying any booking amount</small></div>
      <div class="box"><b>Buying: typical stamp duty</b>${st.m}% for men, ${st.f}% for women, registration about ${st.reg}%.<br><small class="note">${esc(st.note)}</small></div>`;
  }
  $('#regState').addEventListener('change', renderReg);

  /* ================= stamp duty calculator ================= */
  $('#sd-state').innerHTML = stateOpts;
  function presetSD() {
    const st = STATES[$('#sd-state').value], b = $('#sd-buyer').value;
    $('#sd-rate').value = b === 'm' ? st.m : b === 'f' ? st.f : +((st.m + st.f) / 2).toFixed(2);
    $('#sd-reg').value = b === 'f' && st.regF !== undefined ? st.regF : st.reg;
    calcSD();
  }
  function calcSD() {
    const st = STATES[$('#sd-state').value];
    const base = Math.max(num('#sd-price'), num('#sd-circle'));
    const sd = base * num('#sd-rate') / 100;
    let reg = base * num('#sd-reg') / 100; if (st.regCap) reg = Math.min(reg, st.regCap);
    $('#sd-out').innerHTML = `<div class="big">${inr(sd + reg)}</div><div class="rows">
      <span>Value used (higher of price and government value)</span><span>${inr(base)}</span>
      <span>Stamp duty at ${num('#sd-rate')}%</span><span>${inr(sd)}</span>
      <span>Registration fee${st.regCap ? ` (capped at ${inr(st.regCap)})` : ''}</span><span>${inr(reg)}</span>
      <span>Total cost of the home</span><span>${inr(num('#sd-price') + sd + reg)}</span></div>
      <p class="note">${esc(st.note)} Rates are typical 2026 figures; confirm with your state portal's calculator.</p>`;
  }
  $('#sd-state').addEventListener('change', presetSD); $('#sd-buyer').addEventListener('change', presetSD);
  ['#sd-price', '#sd-circle', '#sd-rate', '#sd-reg'].forEach(id => $(id).addEventListener('input', calcSD));

  /* ================= EMI ================= */
  function calcEMI() {
    const P = num('#emi-p'), r = num('#emi-r') / 1200, n = Math.round(num('#emi-y') * 12);
    if (!P || !n) { $('#emi-out').innerHTML = '<p class="note">Enter a loan amount and tenure.</p>'; return; }
    const emi = r ? P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : P / n;
    const total = emi * n, interest = total - P;
    $('#emi-out').innerHTML = `<div class="big">${inr(emi)} <small style="font-size:15px;color:var(--muted)">a month</small></div>
      <div class="split" role="img" aria-label="Principal ${Math.round(P / total * 100)}%, interest ${Math.round(interest / total * 100)}%"><i class="a" style="width:${P / total * 100}%"></i><i class="b" style="width:${interest / total * 100}%"></i></div>
      <div class="legend"><span>Principal ${inr(P)}</span><span class="b">Interest ${inr(interest)}</span></div>
      <div class="rows"><span>Total you repay</span><span>${inr(total)}</span><span>Interest as a share of the loan</span><span>${Math.round(interest / P * 100)}%</span>
      <span>Income needed (EMI under 40% of take-home)</span><span>${inr(emi / 0.4)} a month</span></div>`;
  }
  ['#emi-p', '#emi-r', '#emi-y'].forEach(id => $(id).addEventListener('input', calcEMI));

  /* ================= APR ================= */
  function calcAPR() {
    const P = num('#apr-p'), fee = num('#apr-fee'), emi = num('#apr-emi'), n = Math.round(num('#apr-n'));
    const r = P && emi && n ? FP.computeAPR(P, emi, n, fee) : null;
    if (!r) { $('#apr-out').innerHTML = '<p class="note">The EMIs add up to less than the loan amount. Check the numbers.</p>'; return; }
    const apr = r.apr * 100, cls = apr > 36 ? 'bad' : apr > 18 ? 'warn' : 'ok';
    $('#apr-out').innerHTML = `<div class="big">${apr.toFixed(1)}% a year</div><div class="rows">
      <span>You actually receive (after fee + 18% GST)</span><span>${inr(r.net)}</span>
      <span>You repay in total</span><span>${inr(emi * n)}</span><span>Total cost of borrowing</span><span>${inr(emi * n - r.net)}</span></div>
      <p class="verdict-line ${cls}">${cls === 'bad' ? 'Very expensive. Compare with a bank personal loan before signing.' : cls === 'warn' ? 'Costly. Check whether a bank can offer a lower rate.' : 'In the normal range for personal loans.'}</p>
      <p class="note">RBI-regulated lenders must show the APR in a Key Fact Statement before you sign.</p>`;
  }
  ['#apr-p', '#apr-fee', '#apr-emi', '#apr-n'].forEach(id => $(id).addEventListener('input', calcAPR));

  /* ================= deposit ================= */
  function calcDep() {
    const rent = num('#dep-rent'), d = num('#dep-amt');
    if (!rent) { $('#dep-out').innerHTML = ''; return; }
    const m = d / rent, cls = m > 6 ? 'bad' : m > 3 ? 'warn' : 'ok';
    $('#dep-out').innerHTML = `<div class="big">${m.toFixed(1)} months of rent</div>
      <p class="verdict-line ${cls}">${cls === 'bad' ? 'Very high. Try to negotiate it down to 2 to 3 months.' : cls === 'warn' ? 'Higher than the 2-month cap in the Model Tenancy Act. Common in some cities, but negotiable.' : 'Fair.'}</p>
      <p class="note">The Model Tenancy Act, 2021 caps residential deposits at two months' rent in states that adopt it. Whatever you pay, get a receipt and a refund deadline in writing.</p>`;
  }
  ['#dep-rent', '#dep-amt'].forEach(id => $(id).addEventListener('input', calcDep));

  /* ================= rent receipts ================= */
  const ym = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const fyStart = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
  $('#rr-from').value = `${fyStart}-04`; $('#rr-to').value = ym(new Date(today.getFullYear(), today.getMonth(), 15));
  function receiptsData() {
    const [fy, fm] = ($('#rr-from').value || ym(today)).split('-').map(Number), [ty, tm] = ($('#rr-to').value || ym(today)).split('-').map(Number);
    const months = []; let y = fy, m = fm;
    while ((y < ty || (y === ty && m <= tm)) && months.length < 24) { months.push(new Date(y, m - 1, 1)); m++; if (m > 12) { m = 1; y++; } }
    return months;
  }
  function renderReceipts() {
    const rent = num('#rr-rent'), months = receiptsData(), mode = $('#rr-mode').value, pan = $('#rr-pan').value.trim().toUpperCase();
    const warn = [];
    if (rent * 12 > 100000 && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) warn.push('Your yearly rent is above ₹1 lakh, so add the owner’s PAN (format ABCDE1234F) or a declaration from the owner that they have no PAN.');
    if (mode === 'Cash' && rent > 5000) warn.push('Cash rent above ₹5,000: stick a ₹1 revenue stamp on each receipt and have the owner sign across it.');
    $('#rr-warn').innerHTML = warn.map(esc).join('<br>');
    $('#rr-out').innerHTML = months.map((d, i) => {
      const mon = d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
      return `<div class="receipt"><h4>Rent receipt <small>No. ${String(i + 1).padStart(3, '0')}</small></h4>
        <p>Received from <b>${esc($('#rr-tenant').value)}</b> the sum of <b>${inr(rent)}</b> (Rupees ${words(rent)} only) by ${esc(mode.toLowerCase())} as rent for <b>${mon}</b> for the property at ${esc($('#rr-addr').value)}.</p>
        <p>Owner: <b>${esc($('#rr-owner').value)}</b>${pan ? ` · PAN ${esc(pan)}` : ''}</p>
        <div class="signrow"><span>Date: ____________</span>${mode === 'Cash' && rent > 5000 ? '<span class="stamp">Revenue stamp</span>' : ''}<span>Owner's signature</span></div></div>`;
    }).join('');
  }
  ['#rr-tenant', '#rr-owner', '#rr-pan', '#rr-rent', '#rr-addr', '#rr-from', '#rr-to', '#rr-mode'].forEach(id => $(id).addEventListener('input', renderReceipts));
  $('#rr-print').addEventListener('click', () => tryPrint($('#rr-warn')));
  $('#rr-copy').addEventListener('click', () => {
    const rent = num('#rr-rent'), pan = $('#rr-pan').value.trim().toUpperCase();
    const t = receiptsData().map((d, i) => `RENT RECEIPT No. ${i + 1}\nReceived from ${$('#rr-tenant').value} the sum of Rs. ${rent.toLocaleString('en-IN')} (Rupees ${words(rent)} only) by ${$('#rr-mode').value.toLowerCase()} as rent for ${d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })} for the property at ${$('#rr-addr').value}.\nOwner: ${$('#rr-owner').value}${pan ? ' (PAN ' + pan + ')' : ''}\nDate: ________  Signature: ________`).join('\n\n');
    copyText(t, $('#rr-warn'));
  });

  /* ================= checklists ================= */
  const LISTS = {
    rent: { label: 'Renting a home', groups: [
      ['Before you pay anything', [
        ['Meet the actual owner', 'Ask for the owner’s ID and a recent electricity bill or property tax receipt in their name. Be wary of anyone who only wants an advance by UPI.'],
        ['Visit at different times', 'Check water supply, mobile network, parking and noise in the morning and evening.'],
        ['Agree on the deposit in writing', 'Two to three months is fair in most cities. Get the refund deadline written into the agreement.']]],
      ['The agreement', [
        ['Check it with FinePrint', 'Upload it on the first tab and fix the high-risk clauses before signing.'],
        ['Lock-in applies to both sides', 'If you cannot leave for 6 months, the owner should not be able to ask you to leave either.'],
        ['Notice before visits', 'The owner should give notice (24 hours is common) before entering.'],
        ['Repairs are split clearly', 'Owner: major and structural. Tenant: small day-to-day repairs.'],
        ['Stamp paper of the right value, signed by both and two witnesses', 'Register it if the term is over 11 months, or always in Maharashtra and Tamil Nadu.']]],
      ['Moving in', [
        ['Inventory with photos', 'List every fan, light, appliance and mark, signed by both. This protects your deposit.'],
        ['Meter readings', 'Photograph electricity, water and gas meters on day one.'],
        ['Pay by bank transfer or UPI', 'Never cash without a receipt. Collect monthly receipts for HRA.'],
        ['Police verification done', 'The owner usually files it; keep a copy of the acknowledgement.']]],
      ['Moving out', [
        ['Give written notice on time', 'Email or WhatsApp counts as proof; keep a copy.'],
        ['Joint inspection and photos', 'Compare with the move-in inventory.'],
        ['Get the deposit refund in writing', 'Ask for an itemised list of any deductions with bills.']]]
    ] },
    owner: { label: 'Renting out your home', groups: [
      ['Choosing a tenant', [
        ['Check ID and employment', 'Aadhaar or passport, an employer ID or offer letter, and a previous landlord’s contact.'],
        ['Police verification', 'Mandatory in many cities; file online on your state or city police portal before the tenant moves in.']]],
      ['Paperwork', [
        ['Use a fair agreement', 'Use "Make an agreement" here; balanced terms reduce disputes later.'],
        ['Correct stamp duty and registration', 'An under-stamped agreement can carry a penalty and is weak evidence in court.'],
        ['Inventory annexure', 'List furniture and fittings with photos, signed by the tenant.'],
        ['Give rent receipts and declare rental income', 'Rent is taxable income; the tenant may also need your PAN for HRA.']]],
      ['During the tenancy', [
        ['Give notice before visits', 'Visits without notice are the most common complaint from tenants.'],
        ['Fix major repairs quickly', 'Structural, plumbing and wiring repairs are normally the owner’s job.'],
        ['Refund the deposit on time', 'Deduct only unpaid dues and real damage, with bills.']]]
    ] },
    buy: { label: 'Buying a flat or house', groups: [
      ['Check the project and builder', [
        ['RERA registration', 'Search the project on your state RERA portal; match the registration number, completion date and promoter name with the brochure.'],
        ['Builder track record', 'Visit past projects, check delays and complaints on the RERA portal.'],
        ['Approvals', 'Approved building plan, commencement certificate, and for ready flats the occupancy or completion certificate.']]],
      ['Check the title', [
        ['Title deed chain (ideally 30 years)', 'Who owned it before, and how it was transferred each time.'],
        ['Encumbrance certificate', 'From the Sub-Registrar; shows any loans or charges registered on the property.'],
        ['Property tax and khata / mutation in the seller’s name', 'Paid up to date, with no dues.'],
        ['Society NOC for resale flats', 'And no pending maintenance dues.'],
        ['Have a property lawyer review the documents', 'A title search costs little compared with the price of the home.']]],
      ['Money', [
        ['Home loan sanction before the agreement', 'Banks also check the title, which is a useful second opinion.'],
        ['Budget for stamp duty, registration and GST', 'Use the Calculators tab. GST applies only to under-construction flats.'],
        ['Pay by bank transfer only', 'Never in cash; keep every receipt.']]],
      ['Registration and after', [
        ['Read the agreement for sale with FinePrint', 'Watch for penalties, delay compensation and cancellation terms.'],
        ['Register the sale deed', 'At the Sub-Registrar office with two witnesses, Aadhaar and PAN.'],
        ['Mutation and utilities', 'Transfer property tax, electricity and water connections to your name.']]]
    ] }
  };
  let listKey = 'rent';
  $('#clPick').innerHTML = Object.entries(LISTS).map(([k, v]) => `<button type="button" data-k="${k}" aria-pressed="${k === listKey}">${esc(v.label)}</button>`).join('');
  $$('#clPick button').forEach(b => b.addEventListener('click', () => { listKey = b.dataset.k; $$('#clPick button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); renderList(); }));
  function renderList() {
    const L = LISTS[listKey], done = store.get('cl-' + listKey, {});
    let total = 0, n = 0;
    const html = L.groups.map(([g, items], gi) => `<div class="cl-group"><h3>${esc(g)}</h3>${items.map(([t, d], ii) => {
      const id = gi + '-' + ii; total++; if (done[id]) n++;
      return `<label class="cl-item${done[id] ? ' done' : ''}"><input type="checkbox" data-id="${id}" ${done[id] ? 'checked' : ''}><span><b>${esc(t)}</b><p>${esc(d)}</p></span></label>`;
    }).join('')}</div>`).join('');
    $('#clBody').innerHTML = `<div class="cl-progress"><span>${n} of ${total} done</span><div class="bar"><i style="width:${total ? n / total * 100 : 0}%"></i></div></div>` + html;
    $$('#clBody input').forEach(cb => cb.addEventListener('change', () => { const d = store.get('cl-' + listKey, {}); d[cb.dataset.id] = cb.checked; store.set('cl-' + listKey, d); renderList(); }));
  }

  /* ================= help, glossary, FAQ ================= */
  const HELP = [
    ['Builder delay, faulty product or service', '1915', 'National Consumer Helpline (also 1800-11-4000), or file at <a href="https://consumerhelpline.gov.in" target="_blank" rel="noopener">consumerhelpline.gov.in</a>. Formal cases go to the Consumer Commission through e-Daakhil.'],
    ['Problem with a builder or project', 'RERA', 'File a complaint on your state RERA portal (links in Register &amp; stamp duty).'],
    ['Loan app harassment or a bank / NBFC problem', '14448', 'RBI Integrated Ombudsman. Complain to the lender first, then at <a href="https://cms.rbi.org.in" target="_blank" rel="noopener">cms.rbi.org.in</a>.'],
    ['Money lost to an online or rental scam', '1930', 'Cyber fraud helpline, open 24 hours. Call within the first hour if you can, and report at <a href="https://cybercrime.gov.in" target="_blank" rel="noopener">cybercrime.gov.in</a>.'],
    ['Deposit not returned', 'Notice', 'Send a written notice with the agreement and receipts. If unpaid, approach the Rent Authority or Rent Controller in your district, or file a civil case.'],
    ['Locked out, threatened or belongings removed', '112', 'Emergency number. Eviction must go through due legal process; an owner cannot lock out a tenant on their own.']
  ];
  $('#helpGrid').innerHTML = HELP.map(([t, n, d]) => `<div class="box"><h3>${esc(t)}</h3><div class="num">${n}</div><p style="margin:4px 0 0">${d}</p></div>`).join('');
  const GLOSS = [
    ['Leave and licence', 'An agreement that lets you use a property without creating a tenancy. Common in Maharashtra; gives the owner an easier way to take the property back.'],
    ['Lease', 'An agreement that transfers the right to live in or use a property for a period in return for rent.'],
    ['Lessor / Licensor', 'The owner who gives the property on rent.'],
    ['Lessee / Licensee', 'The tenant who takes the property on rent.'],
    ['Security deposit', 'Money kept by the owner to cover unpaid rent or damage; refundable when you leave.'],
    ['Lock-in period', 'Months during which the agreement cannot be ended without a penalty. Fair only if it binds both sides.'],
    ['Notice period', 'How much warning one side must give before ending the agreement.'],
    ['Normal wear and tear', 'Ordinary ageing from normal use, such as faded paint. Tenants should not pay for it.'],
    ['Escalation clause', 'Fixes how much the rent can go up on renewal.'],
    ['Indemnity', 'A promise to pay for the other side’s losses. Should be limited to losses you actually cause.'],
    ['Forfeit', 'To lose money you have already paid, as a penalty.'],
    ['Sole discretion', 'Only one side decides. A warning sign in any agreement.'],
    ['Stamp duty', 'A state tax paid on agreements and property transfers to make them legally valid as evidence.'],
    ['E-stamp', 'Stamp duty paid online and printed as a certificate, replacing physical stamp paper in most states.'],
    ['Registration', 'Recording a document at the Sub-Registrar office so it becomes a public, legally strong record.'],
    ['Sub-Registrar office', 'The government office where agreements and sale deeds are registered.'],
    ['Notarised agreement', 'Signed before a notary, who confirms identities. It is not the same as registration.'],
    ['Circle rate / Ready reckoner / Guidance value', 'The minimum government value of a property; stamp duty is charged on this or the price, whichever is higher.'],
    ['Agreement for sale', 'The contract signed when you agree to buy and pay an advance; ownership has not passed yet.'],
    ['Sale deed', 'The registered document that transfers ownership to the buyer.'],
    ['Title deed', 'The document that proves who owns the property.'],
    ['Encumbrance certificate (EC)', 'A certificate showing whether the property has any registered loans, mortgages or legal charges.'],
    ['Occupancy certificate (OC)', 'Issued by the local authority when a building is complete and fit to live in.'],
    ['Completion certificate (CC)', 'Confirms the building was built as per the approved plan.'],
    ['Khata / Mutation', 'Updating the local body’s records and property tax account to the new owner’s name.'],
    ['RERA', 'Real Estate (Regulation and Development) Act, 2016. Builders must register projects with the state RERA, and buyers can complain there.'],
    ['Carpet area', 'The usable floor area inside the walls of a flat. RERA requires flats to be sold on carpet area.'],
    ['Power of attorney', 'Authority given to someone to sign or act for you. Check it carefully if a seller uses one.'],
    ['Key Fact Statement (KFS)', 'A summary that RBI-regulated lenders must give before a loan, showing the APR and all charges.'],
    ['APR', 'Annual percentage rate: the true yearly cost of a loan including fees.'],
    ['Arbitration', 'A private way of settling disputes outside court. Both sides should agree on the arbitrator.'],
    ['Jurisdiction', 'Which city’s courts will hear a dispute.']
  ];
  function renderGlossary() {
    const q = ($('#gSearch').value || '').toLowerCase();
    const list = GLOSS.filter(([t, d]) => !q || (t + ' ' + d).toLowerCase().includes(q));
    $('#gloss').innerHTML = list.length ? list.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join('') : '<dd>No matching term.</dd>';
  }
  $('#gSearch').addEventListener('input', renderGlossary);
  const FAQ = [
    ['Why are rent agreements made for 11 months?', 'Under Section 17 of the Registration Act, 1908, a lease of more than one year must be registered. An 11-month agreement avoids compulsory registration in most states, though Maharashtra and Tamil Nadu require registration anyway.'],
    ['Is a notarised agreement enough?', 'Notarisation confirms who signed. It does not replace stamp duty, or registration where registration is required.'],
    ['How much deposit is fair?', 'Two to three months’ rent is fair in most cities. The Model Tenancy Act, 2021 caps it at two months for homes in states that adopt it.'],
    ['Can the owner enter whenever they want?', 'A fair agreement requires notice, commonly 24 hours, except in an emergency.'],
    ['Can the owner keep my whole deposit?', 'Only unpaid dues and the cost of real damage should be deducted, with bills. Ask for an itemised list.'],
    ['Who pays the stamp duty?', 'Whatever the agreement says. Sharing equally is common and fair.'],
    ['Do I need the owner’s PAN for HRA?', 'Yes, if your rent is more than ₹1 lakh a year. If the owner has no PAN, get a signed declaration from them.'],
    ['Is my uploaded agreement safe?', 'Yes. FinePrint reads files inside your browser; nothing is sent to any server.']
  ];
  $('#faq').innerHTML = FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('');

  /* ================= first render ================= */
  renderReg(); presetSD(); calcEMI(); calcAPR(); calcDep(); renderReceipts(); renderList(); renderGlossary();
