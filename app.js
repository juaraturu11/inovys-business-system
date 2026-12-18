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
sidebar?.querySelectorAll(".nav-link").forEach((link) => {
  link.addEventListener("click", closeSidebar);
});

noticeClose?.addEventListener("click", () => noticeBanner?.remove());

const todayLabel = document.querySelector("#todayLabel");
const year = document.querySelector("#year");
const now = new Date();

if (todayLabel) {
  todayLabel.textContent = new Intl.DateTimeFormat("id-ID", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(now);
}

if (year) year.textContent = now.getFullYear();

newTransaction?.addEventListener("click", () => {
  alert("Modul Kasir / POS sedang dalam tahap pembangunan.");
});