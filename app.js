import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase-config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const loginScreen = document.querySelector("#loginScreen");
const loginForm = document.querySelector("#loginForm");
const loginFeedback = document.querySelector("#loginFeedback");
const appShell = document.querySelector("#appShell");
const logoutButton = document.querySelector("#logoutButton");
const bookingRows = document.querySelector("#bookingRows");
const bookingLoadState = document.querySelector("#bookingLoadState");
const refreshBookings = document.querySelector("#refreshBookings");

const mobileMenu = document.querySelector("#mobileMenu");
const sidebar = document.querySelector("#sidebar");
const noticeClose = document.querySelector(".notice-close");
const noticeBanner = document.querySelector(".notice-banner");
const newTransaction = document.querySelector("#newTransaction");

const backdrop = document.createElement("div");
backdrop.className = "sidebar-backdrop";
document.body.append(backdrop);

function closeSidebar() {
  sidebar?.classList.remove("open");
  backdrop.classList.remove("show");
  mobileMenu?.setAttribute("aria-expanded", "false");
}
mobileMenu?.addEventListener("click", () => {
  const isOpen = sidebar.classList.toggle("open");
  backdrop.classList.toggle("show", isOpen);
  mobileMenu.setAttribute("aria-expanded", String(isOpen));
});
backdrop.addEventListener("click", closeSidebar);
sidebar?.querySelectorAll(".nav-link").forEach(link => link.addEventListener("click", closeSidebar));
noticeClose?.addEventListener("click", () => noticeBanner?.remove());

const todayLabel = document.querySelector("#todayLabel");
const year = document.querySelector("#year");
const now = new Date();
if (todayLabel) todayLabel.textContent = new Intl.DateTimeFormat("id-ID", { weekday:"short", day:"numeric", month:"short", year:"numeric" }).format(now);
if (year) year.textContent = now.getFullYear();

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
}
function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? escapeHtml(value) : new Intl.DateTimeFormat("id-ID", {dateStyle:"medium", timeStyle:"short"}).format(date);
}
function renderDetail(booking) {
  const detail = {
    "Detail seserahan": booking.seserahan_details,
    "Detail mahar": booking.mahar_details,
    "Catatan tambahan": booking.general_notes
  };
  const rows = Object.entries(detail).filter(([, value]) => value && (typeof value !== "object" || Object.keys(value).length));
  if (!rows.length) return "<span>—</span>";
  return "<details><summary>Lihat detail</summary><div style='min-width:220px;white-space:pre-wrap;padding:8px 0'>" +
    rows.map(([label,value]) => "<strong>"+escapeHtml(label)+"</strong><br>"+escapeHtml(typeof value === "string" ? value : JSON.stringify(value,null,2))).join("<br><br>") +
    "</div></details>";
}
async function loadBookings() {
  if (bookingLoadState) bookingLoadState.textContent = "Memuat booking dari database...";
  if (bookingRows) bookingRows.innerHTML = '<tr><td colspan="6">Memuat data...</td></tr>';
  const { data, error } = await supabase.from("bookings")
    .select("id, booking_code, customer_name, customer_phone, service_type, event_date, seserahan_details, mahar_details, general_notes, status, created_at")
    .order("created_at", { ascending:false })
    .limit(100);
  if (error) {
    if (bookingLoadState) bookingLoadState.textContent = "Booking tidak dapat dimuat: " + error.message;
    if (bookingRows) bookingRows.innerHTML = '<tr><td colspan="6">Periksa kebijakan SELECT tabel bookings untuk role authenticated.</td></tr>';
    return;
  }
  if (!data?.length) {
    if (bookingLoadState) bookingLoadState.textContent = "Belum ada booking yang masuk.";
    if (bookingRows) bookingRows.innerHTML = '<tr><td colspan="6">Belum ada data booking.</td></tr>';
    return;
  }
  if (bookingLoadState) bookingLoadState.textContent = data.length + " booking terbaru ditampilkan.";
  if (bookingRows) bookingRows.innerHTML = data.map(item => `
    <tr>
      <td><strong>${escapeHtml(item.booking_code || item.id.slice(0,8))}</strong></td>
      <td>${escapeHtml(item.customer_name)}<br><small>${escapeHtml(item.customer_phone)}</small></td>
      <td>${escapeHtml(item.service_type)}</td>
      <td>${formatDate(item.created_at)}</td>
      <td>${escapeHtml(item.status)}</td>
      <td>${renderDetail(item)}</td>
    </tr>`).join("");
}
function showApp(session) {
  const signedIn = Boolean(session);
  if (loginScreen) { loginScreen.hidden = signedIn; loginScreen.style.display = signedIn ? "none" : "grid"; }
  if (appShell) { appShell.hidden = !signedIn; appShell.style.display = signedIn ? "" : "none"; }
  if (signedIn) {
    const avatar = document.querySelector("#userAvatar");
    if (avatar) avatar.textContent = (session.user.email || "A").slice(0,1).toUpperCase();
    loadBookings();
  }
}
loginForm?.addEventListener("submit", async event => {
  event.preventDefault();
  const formData = new FormData(loginForm);
  const button = loginForm.querySelector('button[type="submit"]');
  if (button) { button.disabled = true; button.textContent = "Memeriksa akun..."; }
  if (loginFeedback) loginFeedback.textContent = "";
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get("email") || "").trim(),
    password: String(formData.get("password") || "")
  });
  if (error && loginFeedback) loginFeedback.textContent = "Login gagal: " + error.message;
  if (button) { button.disabled = false; button.textContent = "Masuk"; }
});
logoutButton?.addEventListener("click", async () => {
  await supabase.auth.signOut();
});
refreshBookings?.addEventListener("click", loadBookings);
newTransaction?.addEventListener("click", () => {
  alert("Modul Kasir / POS akan diaktifkan pada tahap berikutnya.");
});

supabase.auth.onAuthStateChange((_event, session) => showApp(session));
supabase.auth.getSession().then(({ data, error }) => {
  if (error && loginFeedback) loginFeedback.textContent = error.message;
  showApp(data?.session || null);
});
