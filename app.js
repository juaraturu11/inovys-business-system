import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase-config.js";
import { buildRecordPayload } from "./lib/forms.js";
import { addCartItem, cartTotals, removeCartItem, updateCartQty } from "./lib/cart.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = (s, root=document) => root.querySelector(s);
const money = n => new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(Number(n||0));
const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const date = v => v ? new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeStyle:"short"}).format(new Date(v)) : "—";
const state = { session:null, profile:null, route:location.hash.slice(1)||"dashboard", products:[], categories:[], cart:[], customers:[], cashAccounts:[], txCodes:{} };

const pages = {
 dashboard:["Dashboard","Ringkasan aktivitas bisnis"],
 pos:["Kasir / POS","Buat transaksi penjualan"],
 transactions:["Transaksi","Daftar seluruh transaksi"],
 bookings:["Booking Masuk","Pesanan dari website Inovy's.id"],
 products:["Produk & Layanan","Kelola katalog produk dan jasa"],
 categories:["Kategori Produk","Kelola kategori katalog Inovy's.id"],
 inventory:["Inventaris","Pantau dan sesuaikan stok barang"],
 customers:["Pelanggan","Database pelanggan"],
 payments:["Pembayaran","Riwayat pembayaran pelanggan"],
 expenses:["Pengeluaran","Catat biaya operasional"],
 cash:["Akun Kas","Kelola kas, bank, dan dompet digital"],
 reports:["Laporan","Ringkasan penjualan dan arus kas"]
};
const configs = {
 products:{table:"products",title:"Produk & Layanan",fields:[
  ["name","Nama", "text",true],["category_id","Kategori","select-categories"],["sku","SKU / Kode","text"],["description","Deskripsi","textarea"],["item_type","Jenis","select",true,["goods","service"]],["unit","Satuan","text"],["selling_price","Harga jual (angka dasar)","number",true],["price_type","Jenis tampilan harga","select",true,["fixed","starting_at","range","consultation"]],["price_display","Label harga katalog","text"],["image_url","URL foto produk","text"],["cost_price","Harga modal","number"],["track_stock","Pantau stok","checkbox"],["current_stock","Stok awal","number"],["is_active","Aktif","checkbox"]
 ],cols:["name","category_id","sku","item_type","price_display","current_stock","is_active"]},
 customers:{table:"customers",title:"Pelanggan",fields:[["full_name","Nama lengkap","text",true],["phone","Nomor telepon","text",true],["email","Email","email"],["notes","Catatan","textarea"]],cols:["full_name","phone","email","created_at"]},
 categories:{table:"categories",title:"Kategori",fields:[["name","Nama kategori","text",true],["description","Deskripsi","textarea"],["is_active","Aktif","checkbox"]],cols:["name","description","is_active"]},
 cash:{table:"cash_accounts",title:"Akun Kas",fields:[["name","Nama akun","text",true],["account_type","Jenis akun","select",true,["cash","bank","e_wallet"]],["opening_balance","Saldo awal","number"],["is_active","Aktif","checkbox"]],cols:["name","account_type","opening_balance","is_active"]},
 expenses:{table:"expenses",title:"Pengeluaran",fields:[["category","Kategori","text",true],["description","Keterangan","text",true],["amount","Jumlah (Rp)","number",true],["cash_account_id","Akun kas","select-accounts"],["payment_method","Metode pembayaran","select",true,["cash","bank_transfer","qris","card","other"]],["notes","Catatan","textarea"]],cols:["expense_code","category","description","amount","expense_date"]},
 inventory:{table:"stock_movements",title:"Mutasi Stok",fields:[["product_id","Produk","select-products",true],["movement_type","Jenis mutasi","select",true,["opening","purchase","adjustment","return"]],["quantity_delta","Jumlah (+ masuk / - keluar)","number",true],["unit_cost","Biaya per unit","number"],["notes","Catatan","textarea"]],cols:["product_id","movement_type","quantity_delta","unit_cost","created_at"]}
};

function setFeedback(message, bad=false){
 let el=$("#globalFeedback"); if(!el){el=document.createElement("div");el.id="globalFeedback";$(".page-content")?.prepend(el);}
 el.textContent=message; el.className=bad?"feedback error":"feedback"; el.hidden=!message;
}
function navActive(){
 document.querySelectorAll(".nav-link").forEach(a=>a.classList.toggle("active",a.getAttribute("href")==="#"+state.route));
}
function shell(){
 const p=$(".page-content"); if(!p)return;
 p.innerHTML='<div id="pageView"></div><footer class="footer"><span>© '+new Date().getFullYear()+' Inovy\'s.id Business System</span><span>Made to simplify your business ✦</span></footer>';
}
function go(route){ if(!pages[route])route="dashboard"; state.route=route; if(location.hash!=="#"+route)history.replaceState(null,"","#"+route); navActive(); render(); closeSidebar(); }
function closeSidebar(){ $("#sidebar")?.classList.remove("open"); $(".sidebar-backdrop")?.classList.remove("show"); $("#mobileMenu")?.setAttribute("aria-expanded","false"); }

async function loadBookings(){
 const {data,error}=await supabase.from("bookings").select("*").order("created_at",{ascending:false}).limit(100);
 if(error)throw error; return data||[];
}
async function loadRows(table, order="created_at"){
 const {data,error}=await supabase.from(table).select("*").order(order,{ascending:false}).limit(200);
 if(error)throw error; return data||[];
}
function tableHtml(rows, cols, table){
 if(!rows.length)return '<p class="empty-state">Belum ada data.</p>';
 const editable=["products","customers","cash_accounts","expenses","stock_movements","categories"].includes(table);
 return '<div class="table-wrap"><table><thead><tr>'+cols.map(c=>'<th>'+esc(label(c))+'</th>').join("")+(editable?'<th>Aksi</th>':'')+'</tr></thead><tbody>'+
 rows.map(r=>'<tr>'+cols.map(c=>'<td>'+cell(c,r[c],r)+'</td>').join("")+(editable?'<td><button class="mini-btn" data-edit="'+esc(r.id)+'">Ubah</button> <button class="mini-btn danger" data-delete="'+esc(r.id)+'">Hapus</button></td>':'')+'</tr>').join("")+
 '</tbody></table></div>';
}
function label(k){return ({full_name:"Nama pelanggan",phone:"Telepon",created_at:"Dibuat",updated_at:"Diperbarui",item_type:"Jenis",selling_price:"Harga dasar",price_display:"Tampilan harga",price_type:"Jenis harga",image_url:"URL foto",cost_price:"Harga modal",current_stock:"Stok",is_active:"Aktif",opening_balance:"Saldo awal",quantity_delta:"Perubahan stok",movement_type:"Jenis mutasi",unit_cost:"Biaya/unit",expense_code:"Kode",expense_date:"Tanggal",payment_method:"Metode",grand_total:"Total",transaction_code:"Kode transaksi",transaction_id:"Transaksi",payment_status:"Status pembayaran",source:"Sumber",transaction_date:"Tanggal",payment_code:"Kode pembayaran",paid_at:"Dibayar",booking_code:"Kode booking",customer_name:"Pelanggan",customer_phone:"Telepon",service_type:"Layanan",status:"Status",event_date:"Tanggal acara",amount:"Jumlah",category:"Kategori",description:"Keterangan",name:"Nama",sku:"SKU",email:"Email",account_type:"Jenis akun",notes:"Catatan"})[k]||k.replaceAll("_"," ");}
function cell(k,v,r){
 if(k==="is_active")return v?"Ya":"Tidak";
 if(["selling_price","cost_price","opening_balance","amount","grand_total","unit_cost"].includes(k))return money(v);
 if(k==="created_at"||k==="updated_at"||k==="expense_date"||k==="transaction_date"||k==="paid_at")return date(v);
 if(k==="product_id")return esc(state.products.find(p=>p.id===v)?.name||String(v||"").slice(0,8));
 if(k==="category_id")return esc(state.categories.find(c=>c.id===v)?.name||"—");
 if(k==="cash_account_id")return esc(state.cashAccounts.find(p=>p.id===v)?.name||"—");
 if(k==="transaction_id")return esc(state.txCodes?.[v]||String(v||"").slice(0,8));
 if(k==="payment_status")return esc(v==="confirmed"?"Terkonfirmasi":v==="void"?"Dibatalkan":v??"—");
 if(k==="status")return esc({draft:"Draft",posted:"Diposting",void:"Dibatalkan"}[v]||v||"—");
 if(k==="source")return esc({pos:"POS",booking:"Booking"}[v]||v||"—");
 if(typeof v==="object"&&v!==null)return esc(JSON.stringify(v));
 return esc(v??"—");
}
function formFields(cfg,row={}){
 return cfg.fields.map(([key,title,type,required,opts])=>{
 let val=row[key]??(type==="checkbox"?(key==="is_active"): "");
 if(type==="select-categories")return '<label>'+esc(title)+'<select name="'+key+'"><option value="">— Tanpa kategori —</option>'+state.categories.map(c=>'<option value="'+c.id+'" '+(val===c.id?"selected":"")+'>'+esc(c.name)+'</option>').join("")+'</select></label>';
 if(type==="select-products")return '<label>'+esc(title)+'<select name="'+key+'" '+(required?"required":"")+'>'+state.products.map(p=>'<option value="'+p.id+'" '+(val===p.id?"selected":"")+'>'+esc(p.name)+'</option>').join("")+'</select></label>';
 if(type==="select-accounts")return '<label>'+esc(title)+'<select name="'+key+'"><option value="">— Pilih akun —</option>'+state.cashAccounts.map(p=>'<option value="'+p.id+'" '+(val===p.id?"selected":"")+'>'+esc(p.name)+'</option>').join("")+'</select></label>';
 if(type==="select")return '<label>'+esc(title)+'<select name="'+key+'" '+(required?"required":"")+'>'+opts.map(o=>'<option value="'+o+'" '+(val===o?"selected":"")+'>'+esc(o)+'</option>').join("")+'</select></label>';
 if(type==="checkbox")return '<label class="check-field"><input type="checkbox" name="'+key+'" '+(val?"checked":"")+'> '+esc(title)+'</label>';
 if(type==="textarea")return '<label>'+esc(title)+'<textarea name="'+key+'" rows="3">'+esc(val)+'</textarea></label>';
 return '<label>'+esc(title)+'<input name="'+key+'" type="'+type+'" value="'+esc(val)+'" '+(required?"required":"")+' '+(type==="number"?(key==="quantity_delta"?'step="0.001"':'step="0.01" min="0"'):"")+'></label>';
 }).join("");
}
async function openEditor(configKey,id=null){
 const cfg=configs[configKey]; let row={};
 if(id){const {data,error}=await supabase.from(cfg.table).select("*").eq("id",id).single();if(error)throw error;row=data;}
 const modal=document.createElement("div");modal.className="modal-backdrop";
 modal.innerHTML='<form class="modal-card"><div class="panel-heading"><div><h2>'+(id?"Ubah ":"Tambah ")+cfg.title+'</h2><p>Data tersimpan ke database Inovy\'s.id</p></div><button type="button" class="mini-btn" data-close>×</button></div><div class="form-grid">'+formFields(cfg,row)+'</div><div class="modal-actions"><button type="button" class="filter-button" data-close>Batal</button><button class="primary-button" type="submit">Simpan</button></div><p class="form-error" role="alert"></p></form>';
 document.body.append(modal);
 modal.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>modal.remove());
 modal.onclick=e=>{if(e.target===modal)modal.remove();};
 modal.querySelector("form").onsubmit=async e=>{
  e.preventDefault();const f=e.currentTarget;const btn=f.querySelector('[type=submit]');btn.disabled=true;
  const fd=new FormData(f);
  const payload=buildRecordPayload(cfg.fields,k=>fd.get(k),k=>f.elements[k]?.checked);
  if(configKey==="products"&&payload.track_stock===false)payload.current_stock=0;
  const result=id?await supabase.from(cfg.table).update(payload).eq("id",id):await supabase.from(cfg.table).insert(payload);
  if(result.error){f.querySelector(".form-error").textContent=result.error.message;btn.disabled=false;return;}
  modal.remove();await render();
 };
}
async function removeRow(table,id){if(!confirm("Hapus data ini? Tindakan ini tidak selalu dapat dibatalkan."))return;const {error}=await supabase.from(table).delete().eq("id",id);if(error)throw error;await render();}

async function dashboard(){
 const [summaryResult,recentResult,bookingCountResult,productCountResult]=await Promise.all([
  supabase.rpc("get_business_summary"),
  supabase.from("transactions").select("*").order("transaction_date",{ascending:false}).limit(8),
  supabase.from("bookings").select("*",{count:"exact",head:true}),
  supabase.from("products").select("*",{count:"exact",head:true})
 ]);
 if(summaryResult.error)throw summaryResult.error;
 if(recentResult.error)throw recentResult.error;
 if(bookingCountResult.error)throw bookingCountResult.error;
 if(productCountResult.error)throw productCountResult.error;
 const summary=summaryResult.data||{},recent=recentResult.data||[];
 $("#pageView").innerHTML='<div class="welcome-row"><div><p class="eyebrow">OVERVIEW BISNIS</p><h1>Selamat datang di Inovy\'s.id ✦</h1><p class="page-subtitle">Ringkasan aktivitas bisnis hari ini.</p></div><button class="primary-button" id="quickPOS">＋ Transaksi baru</button></div><div class="stats-grid">'+[
 ["Penjualan hari ini",money(summary.today_sales)],
 ["Pembayaran diterima",money(summary.today_payments)],
 ["Transaksi tercatat",Number(summary.total_transactions||0)],
 ["Pengeluaran hari ini",money(summary.today_expenses)]
 ].map(([a,b])=>'<article class="stat-card"><div class="stat-top">'+a+'</div><div class="stat-value">'+b+'</div></article>').join("")+'</div><div class="section-heading"><div><h2>Aktivitas terbaru</h2><p>'+Number(bookingCountResult.count||0)+' booking masuk · '+Number(productCountResult.count||0)+' produk/layanan</p></div></div>'+tableHtml(recent,["transaction_code","transaction_date","grand_total","status"],"transactions");
 $("#quickPOS").onclick=()=>go("pos");
}
async function genericPage(key){
 const cfg=configs[key];let rows=await loadRows(cfg.table,"created_at");
 if(key==="inventory"){const {data,error}=await supabase.from("products").select("*").order("name");if(error)throw error;state.products=data||[];}
 if(key==="products"||key==="categories"){const {data,error}=await supabase.from("categories").select("*").order("name");if(error)throw error;state.categories=data||[];}
 $("#pageView").innerHTML='<div class="section-heading"><div><h1>'+cfg.title+'</h1><p>Kelola data '+cfg.title.toLowerCase()+'</p></div><button class="primary-button" id="addRecord">＋ Tambah data</button></div>'+tableHtml(rows,cfg.cols,cfg.table);
 $("#addRecord").onclick=()=>openEditor(key);
 $("#pageView").querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>openEditor(key,b.dataset.edit).catch(e=>setFeedback(e.message,true)));
 $("#pageView").querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>removeRow(cfg.table,b.dataset.delete).catch(e=>setFeedback(e.message,true)));
}
async function bookingsPage(){
 const rows=await loadBookings();
 const statuses=["Menunggu Konfirmasi","Dikonfirmasi","Dalam Pengerjaan","Selesai","Dibatalkan"];
 $("#pageView").innerHTML='<div class="section-heading"><div><h1>Booking Masuk</h1><p>Data pesanan dari website Booking Inovy\'s.id</p></div><button class="filter-button" id="reloadBookings">↻ Muat ulang</button></div>'+
 (rows.length?'<div class="table-wrap"><table><thead><tr><th>Kode</th><th>Pelanggan</th><th>Kontak</th><th>Layanan</th><th>Tanggal masuk</th><th>Status</th><th>Detail</th><th>Aksi</th></tr></thead><tbody>'+
 rows.map(r=>'<tr><td>'+esc(r.booking_code)+'</td><td>'+esc(r.customer_name)+'</td><td>'+esc(r.customer_phone)+'</td><td>'+esc(r.service_type)+'</td><td>'+date(r.created_at)+'</td><td><select data-booking-status="'+esc(r.id)+'">'+statuses.map(v=>'<option value="'+esc(v)+'" '+(r.status===v?'selected':'')+'>'+esc(v)+'</option>').join("")+'</select></td><td><details><summary>Lihat detail</summary><pre>'+esc(JSON.stringify({seserahan:r.seserahan_details,mahar:r.mahar_details,catatan:r.general_notes},null,2))+'</pre></details></td><td><button class="mini-btn" data-save-booking="'+esc(r.id)+'">Simpan</button></td></tr>').join("")+
 '</tbody></table></div>':'<p class="empty-state">Belum ada booking.</p>');
 $("#reloadBookings").onclick=()=>render();
 $("#pageView").querySelectorAll("[data-save-booking]").forEach(btn=>btn.onclick=async()=>{
  const id=btn.dataset.saveBooking;
  const select=$("#pageView").querySelector('[data-booking-status="'+id+'"]');
  btn.disabled=true;
  const {error}=await supabase.from("bookings").update({status:select.value}).eq("id",id);
  if(error){setFeedback("Gagal memperbarui booking: "+error.message,true);btn.disabled=false;return;}
  setFeedback("Status booking berhasil diperbarui.");
  await render();
 });
}
async function transactionsPage(){
 const rows=await loadRows("transactions","transaction_date");
 $("#pageView").innerHTML='<div class="section-heading"><div><h1>Transaksi</h1><p>Riwayat penjualan dan status transaksi</p></div><button class="primary-button" id="newSale">＋ Transaksi baru</button></div>'+tableHtml(rows,["transaction_code","transaction_date","source","grand_total","status"],"transactions");
 $("#newSale").onclick=()=>go("pos");
}
async function posPage(){
 const [products,customers,accounts]=await Promise.all([
  supabase.from("products").select("*").eq("is_active",true).order("name"),
  supabase.from("customers").select("*").order("full_name"),
  supabase.from("cash_accounts").select("*").eq("is_active",true).order("name")
 ]);
 if(products.error)throw products.error;if(customers.error)throw customers.error;if(accounts.error)throw accounts.error;
 state.products=products.data||[];state.customers=customers.data||[];state.cashAccounts=accounts.data||[];
 let rememberedAccount=null;
 try{rememberedAccount=localStorage.getItem("inovys_pos_account");}catch{}
 const defaultAccount=state.cashAccounts.find(a=>a.id===rememberedAccount)||state.cashAccounts[0];
 const customerOptions='<option value="">Pelanggan umum</option>'+state.customers.map(c=>'<option value="'+c.id+'">'+esc(c.full_name)+' · '+esc(c.phone)+'</option>').join("");
 const productOptions='<option value="">Pilih produk / layanan</option>'+state.products.map(p=>'<option value="'+p.id+'">'+esc(p.name)+' — '+esc(p.price_display||money(p.selling_price))+(p.track_stock?' · stok '+esc(p.current_stock):'')+'</option>').join("");
 const accountOptions=state.cashAccounts.length
  ?state.cashAccounts.map(a=>'<option value="'+a.id+'"'+(a.id===defaultAccount?.id?' selected':'')+'>'+esc(a.name)+'</option>').join("")
  :'<option value="">Belum ada akun kas aktif</option>';
 $("#pageView").innerHTML=`<div class="section-heading"><div><h1>Kasir / POS</h1><p>Isi item, pembayaran, lalu simpan transaksi</p></div></div>
 <section class="panel pos-card">
  <label class="pos-field pos-customer">Pelanggan
   <select id="posCustomer">${customerOptions}</select>
  </label>
  <div class="pos-table-wrap">
   <table class="pos-table">
    <thead><tr><th>Daftar Item</th><th>Qty</th><th>Harga</th></tr></thead>
    <tbody id="cartRows"></tbody>
   </table>
  </div>
  <div class="pos-add">
   <label class="pos-field">Tambah item
    <select id="posProduct">${productOptions}</select>
   </label>
   <label class="pos-field">Qty
    <input id="posQty" type="number" min="0.001" step="0.001" value="1">
   </label>
   <button type="button" class="primary-button" id="addItem">＋ Tambah</button>
  </div>
  <div class="pos-bottom">
   <div class="pos-payment">
    <label class="pos-field">Catatan
     <textarea id="posNotes" rows="2" placeholder="Opsional"></textarea>
    </label>
    <div class="pos-grid">
     <label class="pos-field">Diskon (Rp)<input id="posDiscount" type="number" min="0" value="0"></label>
     <label class="pos-field">Metode<select id="posMethod"><option value="cash">Tunai</option><option value="bank_transfer">Transfer bank</option><option value="qris">QRIS</option><option value="card">Kartu</option><option value="other">Lainnya</option></select></label>
     <label class="pos-field">Bayar sekarang (Rp)<input id="posPaid" type="number" min="0" value="0"></label>
     <label class="pos-field">Akun penerimaan<select id="posAccount" required>${accountOptions}</select></label>
    </div>
   </div>
   <div class="pos-summary">
    <div class="pos-sum-line"><span>Subtotal</span><strong id="posSubtotal">Rp0</strong></div>
    <div class="pos-sum-line"><span>Diskon</span><strong id="posDiscountView">Rp0</strong></div>
    <div class="pos-total"><span>Total</span><strong id="posTotal">Rp0</strong></div>
    <button class="primary-button" id="saveSale">Simpan transaksi</button>
   </div>
  </div>
 </section>`;
 state.cart=[];
 if(!state.cashAccounts.length)setFeedback("Belum ada akun kas aktif. Tambahkan akun kas terlebih dahulu.",true);
 const updateTotals=()=>{const totals=cartTotals(state.cart,$("#posDiscount").value);$("#posSubtotal").textContent=money(totals.subtotal);$("#posDiscountView").textContent=money(totals.discount);$("#posTotal").textContent=money(totals.total);$("#saveSale").disabled=!state.cart.length||!state.cashAccounts.length;};
 const redraw=()=>{
  $("#cartRows").innerHTML=state.cart.length?state.cart.map((x,i)=>'<tr><td><div class="pos-item-cell"><div><strong>'+esc(x.name)+'</strong><small>@ '+money(x.price)+(x.track_stock?' · stok '+esc(x.stock):'')+'</small></div><button type="button" class="mini-btn danger" data-remove="'+i+'" aria-label="Hapus item">×</button></div></td><td><input class="pos-qty" type="number" min="0.001" step="0.001" value="'+x.qty+'"'+(x.track_stock?' max="'+esc(x.stock)+'"':'')+' data-qty="'+i+'"></td><td class="pos-price">'+money(x.qty*x.price)+'</td></tr>').join(""):'<tr><td colspan="3" class="pos-empty">Belum ada item. Tambahkan melalui form di bawah nota.</td></tr>';
  updateTotals();
 };
 const addSelected=()=>{
  const product=state.products.find(p=>p.id===$("#posProduct").value);
  const result=addCartItem(state.cart,product,$("#posQty").value);
  if(result.error){setFeedback(result.message,true);return false;}
  state.cart=result.cart;setFeedback("");
  $("#posQty").value=1;$("#posProduct").value="";
  redraw();$("#posProduct").focus();
  return true;
 };
 $("#addItem").onclick=addSelected;
 $("#posProduct").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();addSelected();}};
 $("#posQty").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();addSelected();}};
 $("#cartRows").addEventListener("input",e=>{
  if(e.target.dataset.qty!==undefined){
   const i=Number(e.target.dataset.qty),line=state.cart[i];
   if(line){line.qty=Math.max(.001,Number(e.target.value)||.001);updateTotals();}
  }
 });
 $("#cartRows").addEventListener("change",e=>{
  if(e.target.dataset.qty!==undefined){
   const result=updateCartQty(state.cart,Number(e.target.dataset.qty),e.target.value);
   state.cart=result.cart;if(result.message)setFeedback(result.message,true);redraw();
  }
 });
 $("#cartRows").addEventListener("click",e=>{
  const button=e.target.closest("[data-remove]");
  if(button){state.cart=removeCartItem(state.cart,Number(button.dataset.remove));redraw();}
 });
 $("#posDiscount").oninput=updateTotals;
 $("#posAccount").onchange=e=>{try{localStorage.setItem("inovys_pos_account",e.target.value);}catch{}};
 $("#saveSale").onclick=async()=>{
  const btn=$("#saveSale");btn.disabled=true;
  try{
   const totals=cartTotals(state.cart,$("#posDiscount").value),paid=Number($("#posPaid").value||0);
   if(!state.cashAccounts.length)throw new Error("Belum ada akun kas aktif. Tambahkan akun kas terlebih dahulu.");
   if(paid<0||paid>totals.total)throw new Error("Pembayaran harus antara Rp0 dan total transaksi.");
   const accountId=$("#posAccount").value;
   if(!accountId)throw new Error("Akun kas penerimaan tidak ditemukan.");
   const customerId=$("#posCustomer").value||null;
   const items=state.cart.map(x=>{return {product_id:x.id,quantity:x.qty};});
   const {data:created,error:createError}=await supabase.rpc("create_pos_transaction",{
    p_customer_id:customerId,
    p_discount_amount:totals.discount,
    p_notes:$("#posNotes").value,
    p_items:items,
    p_paid_amount:paid,
    p_cash_account_id:accountId,
    p_payment_method:$("#posMethod").value
   });
   if(createError)throw createError;
   alert("Transaksi "+created.transaction_code+" berhasil disimpan. Total "+money(created.grand_total));
   state.cart=[];go("transactions");
  }catch(err){setFeedback(err.message||"Gagal menyimpan transaksi",true);btn.disabled=false;}
 };
 redraw();
}
async function paymentsPage(){
 const [result,txResult,accountResult]=await Promise.all([
  supabase.from("payments").select("*").order("paid_at",{ascending:false}).limit(200),
  supabase.from("transactions").select("id,transaction_code,grand_total,status").order("transaction_date",{ascending:false}),
  supabase.from("cash_accounts").select("id,name").eq("is_active",true).order("name")
 ]);
 if(result.error)throw result.error;if(txResult.error)throw txResult.error;if(accountResult.error)throw accountResult.error;
 const rows=result.data||[],tx=txResult.data||[],accounts=accountResult.data||[];
 state.txCodes=Object.fromEntries(tx.map(t=>[t.id,t.transaction_code]));
 const payableTx=tx.filter(t=>t.status==="posted");
 $("#pageView").innerHTML='<div class="section-heading"><div><h1>Pembayaran</h1><p>Catat DP, cicilan, dan pelunasan</p></div><button class="primary-button" id="addPayment">＋ Catat pembayaran</button></div>'+tableHtml(rows,["payment_code","transaction_id","amount","payment_method","payment_status","paid_at"],"payments");
 $("#addPayment").onclick=()=>{
  const modal=document.createElement("div");modal.className="modal-backdrop";
  modal.innerHTML='<form class="modal-card"><div class="panel-heading"><div><h2>Catat pembayaran</h2><p>Pilih transaksi dan masukkan jumlah yang diterima.</p></div><button type="button" class="mini-btn" data-close>×</button></div><label>Transaksi<select name="transaction_id" required>'+payableTx.map(t=>'<option value="'+t.id+'">'+esc(t.transaction_code)+' · '+money(t.grand_total)+'</option>').join("")+'</select></label><label>Akun kas<select name="cash_account_id"><option value="">Tidak ditentukan</option>'+accounts.map(a=>'<option value="'+a.id+'">'+esc(a.name)+'</option>').join("")+'</select></label><label>Jumlah diterima (Rp)<input name="amount" type="number" min="1" step="0.01" required></label><label>Metode<select name="payment_method"><option value="cash">Tunai</option><option value="bank_transfer">Transfer bank</option><option value="qris">QRIS</option><option value="card">Kartu</option><option value="other">Lainnya</option></select></label><label>Nomor referensi<input name="reference_number"></label><label>Catatan<textarea name="notes"></textarea></label><div class="modal-actions"><button type="button" class="filter-button" data-close>Batal</button><button class="primary-button" type="submit">Simpan pembayaran</button></div><p class="form-error"></p></form>';
  document.body.append(modal);modal.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>modal.remove());
  modal.querySelector("form").onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,fd=new FormData(form),btn=form.querySelector('[type=submit]');btn.disabled=true;
   const {error}=await supabase.from("payments").insert({transaction_id:fd.get("transaction_id"),cash_account_id:fd.get("cash_account_id")||null,amount:Number(fd.get("amount")),payment_method:fd.get("payment_method"),reference_number:fd.get("reference_number")||null,notes:fd.get("notes")||"",received_by:state.session.user.id});
   if(error){form.querySelector(".form-error").textContent=error.message;btn.disabled=false;return;}modal.remove();await render();
  };
 };
}
async function reportsPage(){
 const {data,error}=await supabase.rpc("get_business_summary");
 if(error)throw error;
 const summary=data||{};
 $("#pageView").innerHTML='<div class="section-heading"><div><h1>Laporan</h1><p>Ringkasan kumulatif seluruh data</p></div></div><div class="stats-grid">'+[["Total penjualan",money(summary.total_sales)],["Pembayaran diterima",money(summary.total_payments)],["Pengeluaran tercatat",money(summary.total_expenses)],["Sisa tagihan",money(summary.outstanding)]].map(([a,b])=>'<article class="stat-card"><div class="stat-top">'+a+'</div><div class="stat-value">'+b+'</div></article>').join("")+'</div><p class="empty-state">Angka dihitung dari transaksi berstatus posted, pembayaran confirmed, dan pengeluaran yang tercatat.</p>';
}
async function render(){
 const view=$("#pageView");if(!view)return;
 view.innerHTML='<p class="empty-state">Memuat data…</p>';
 try{
  if(state.route==="dashboard")await dashboard();
  else if(state.route==="pos")await posPage();
  else if(state.route==="transactions")await transactionsPage();
  else if(state.route==="bookings")await bookingsPage();
  else if(state.route==="payments")await paymentsPage();
  else if(state.route==="reports")await reportsPage();
  else if(configs[state.route])await genericPage(state.route);
  else view.innerHTML='<p class="empty-state">Halaman belum tersedia.</p>';
 }catch(e){view.innerHTML='<div class="feedback error">Gagal memuat: '+esc(e.message)+'</div>';console.error(e);}
}
let authViewRun=0;
async function showApp(session){
 const run=++authViewRun;
 state.session=session;
 const login=$("#loginScreen"),app=$("#appShell");
 if(!session){
  state.profile=null;
  login.hidden=false;login.style.display="grid";
  app.hidden=true;app.style.display="none";
  return;
 }
 login.hidden=true;login.style.display="none";
 app.hidden=false;app.style.display="";
 const {data:profile,error}=await supabase.from("profiles")
  .select("full_name,role,is_active")
  .eq("user_id",session.user.id)
  .maybeSingle();
 if(run!==authViewRun)return;
 if(error||!profile||!profile.is_active||!["owner","admin","cashier","production"].includes(profile.role)){
  state.profile=null;
  $("#loginFeedback").textContent=error
   ?"Tidak dapat memeriksa profil staf: "+error.message
   :"Akun ini belum memiliki profil staf aktif. Hubungi owner Inovy's.id.";
  await supabase.auth.signOut();
  return;
 }
 state.profile=profile;
 const displayName=profile.full_name||session.user.email||"Staf";
 const roleNames={owner:"Owner",admin:"Administrator",cashier:"Kasir",production:"Produksi"};
 const avatar=(displayName.trim()[0]||"I").toUpperCase();
 $("#userAvatar").textContent=avatar;
 $(".avatar").textContent=avatar;
 $(".profile-copy strong").textContent=displayName;
 $(".profile-copy small").textContent=roleNames[profile.role]||profile.role;
 const welcome=$(".welcome-row h1");
 if(welcome)welcome.innerHTML="Selamat datang, "+esc(displayName)+"! <span>✦</span>";
 shell();go(state.route);
}
const mobile=$("#mobileMenu"),side=$("#sidebar");
if(mobile)mobile.onclick=()=>{const open=side.classList.toggle("open");$(".sidebar-backdrop")?.classList.toggle("show",open);mobile.setAttribute("aria-expanded",String(open));};
const backdrop=document.createElement("div");backdrop.className="sidebar-backdrop";document.body.append(backdrop);backdrop.onclick=closeSidebar;
side?.querySelectorAll(".nav-link").forEach(a=>a.addEventListener("click",e=>{e.preventDefault();go(a.hash.slice(1));}));
window.addEventListener("hashchange",()=>{const route=location.hash.slice(1);if(pages[route]){state.route=route;navActive();render();}});
$("#logoutButton")?.addEventListener("click",()=>supabase.auth.signOut());
$("#loginForm")?.addEventListener("submit",async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('[type=submit]');b.disabled=true;b.textContent="Memeriksa akun…";$("#loginFeedback").textContent="";const {error}=await supabase.auth.signInWithPassword({email:f.elements.email.value.trim(),password:f.elements.password.value});if(error)$("#loginFeedback").textContent="Login gagal: "+error.message;b.disabled=false;b.textContent="Masuk";});
supabase.auth.onAuthStateChange((_event,session)=>showApp(session));
supabase.auth.getSession().then(({data,error})=>{if(error)$("#loginFeedback").textContent=error.message;showApp(data?.session||null);});
