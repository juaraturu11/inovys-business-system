import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY, isSupabaseConfigured } from "../supabase-config.js";

const supabase = isSupabaseConfigured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const menuButton = document.querySelector(".menu-toggle");
const nav = document.querySelector(".nav-links");
if (menuButton && nav) {
  menuButton.addEventListener("click", () => {
    const isOpen = nav.classList.toggle("open");
    menuButton.setAttribute("aria-expanded", String(isOpen));
    menuButton.textContent = isOpen ? "×" : "☰";
  });
  nav.querySelectorAll("a").forEach(link => link.addEventListener("click", () => {
    nav.classList.remove("open");
    menuButton.setAttribute("aria-expanded", "false");
    menuButton.textContent = "☰";
  }));
}

const serviceSelect = document.querySelector("#service-select");
const serviceFields = {
  seserahan: document.querySelector("#seserahan-fields"),
  mahar: document.querySelector("#mahar-fields"),
  buket: document.querySelector("#buket-fields"),
  craft: document.querySelector("#craft-fields"),
  akademik: document.querySelector("#akademik-fields")
};

function updateServiceFields() {
  const service = serviceSelect?.value || "";
  if (serviceFields.seserahan) serviceFields.seserahan.hidden = !(service === "Seserahan" || service === "Seserahan & Mahar");
  if (serviceFields.mahar) serviceFields.mahar.hidden = !(service === "Mahar" || service === "Seserahan & Mahar");
  if (serviceFields.buket) serviceFields.buket.hidden = service !== "Buket";
  if (serviceFields.craft) serviceFields.craft.hidden = service !== "Craft";
  if (serviceFields.akademik) serviceFields.akademik.hidden = service !== "Skripsi & Jurnal";
}
if (serviceSelect) {
  serviceSelect.addEventListener("change", updateServiceFields);
  document.querySelectorAll("[data-service]").forEach(link => {
    link.addEventListener("click", () => {
      serviceSelect.value = link.dataset.service;
      updateServiceFields();
    });
  });
}

const year = document.querySelector("#year");
if (year) year.textContent = new Date().getFullYear();

const form = document.querySelector("#booking-form");
const feedback = document.querySelector("#booking-feedback");
const whatsappFallback = document.querySelector("#booking-whatsapp-fallback");
const whatsappBusinessNumber = "6285643017352";

function formValue(data, name) {
  return (data.get(name) || "").toString().trim();
}
function moneyValue(data, name) {
  const value = formValue(data, name);
  return value ? Number(value) : null;
}
function makeWhatsAppMessage(data) {
  const service = formValue(data, "service");
  const lines = [
    "Halo Inovy's.id, saya ingin melakukan booking.",
    "",
    "DATA PELANGGAN",
    "Nama: " + formValue(data, "name"),
    "WhatsApp: " + formValue(data, "phone"),
    "Layanan: " + service,
    "",
    "DETAIL PESANAN"
  ];
  if (service === "Seserahan" || service === "Seserahan & Mahar") {
    lines.push(
      "— SESERAHAN —",
      "Tipe box: " + (formValue(data, "boxType") || "-"),
      "Jumlah box: " + (formValue(data, "boxQty") || "-"),
      "Warna bunga: " + (formValue(data, "flowerColor") || "-"),
      "Daftar barang: " + (formValue(data, "items") || "-"),
      "Request: " + (formValue(data, "seserahanRequest") || "-"),
      "Deadline: " + (formValue(data, "seserahanDeadline") || "-"),
      "Perkiraan budget: " + (moneyValue(data, "seserahanBudget") !== null ? "Rp " + formValue(data, "seserahanBudget") : "-"),
      ""
    );
  }
  if (service === "Mahar" || service === "Seserahan & Mahar") {
    lines.push(
      "— MAHAR —",
      "Tipe figura: " + (formValue(data, "frameType") || "-"),
      "Nama calon pengantin: " + (formValue(data, "coupleNames") || "-"),
      "Tanggal pernikahan: " + (formValue(data, "weddingDate") || "-"),
      "Nominal mahar: " + (formValue(data, "nominal") ? "Rp " + formValue(data, "nominal") : "-"),
      "Request desain: " + (formValue(data, "maharRequest") || "-"),
      "Deadline: " + (formValue(data, "maharDeadline") || "-"),
      "Perkiraan budget: " + (moneyValue(data, "maharBudget") !== null ? "Rp " + formValue(data, "maharBudget") : "-")
    );
  }

  const additionalDetails = {
    Buket: [
      "— BUKET —",
      "Jenis buket: " + (formValue(data, "buketType") || "-"),
      "Warna buket: " + (formValue(data, "buketColor") || "-"),
      "Isi buket: " + (formValue(data, "buketContents") || "-"),
      "Deadline: " + (formValue(data, "buketDeadline") || "-"),
      "Request: " + (formValue(data, "buketRequest") || "-"),
      "Perkiraan budget: " + (moneyValue(data, "buketBudget") !== null ? "Rp " + formValue(data, "buketBudget") : "-")
    ],
    Craft: [
      "— CRAFT —",
      "Jenis craft: " + (formValue(data, "craftType") || "-"),
      "Ukuran: " + (formValue(data, "craftSize") || "-"),
      "Jumlah: " + (formValue(data, "craftQty") || "-"),
      "Bahan: " + (formValue(data, "craftMaterial") || "-"),
      "Deadline: " + (formValue(data, "craftDeadline") || "-"),
      "Request: " + (formValue(data, "craftRequest") || "-"),
      "Perkiraan budget: " + (moneyValue(data, "craftBudget") !== null ? "Rp " + formValue(data, "craftBudget") : "-")
    ],
    "Skripsi & Jurnal": [
      "— SKRIPSI & JURNAL —",
      "Jenis layanan: " + (formValue(data, "academicService") || "-"),
      "Jenis dokumen: " + (formValue(data, "academicDocument") || "-"),
      "Deadline: " + (formValue(data, "academicDeadline") || "-"),
      "Request: " + (formValue(data, "academicRequest") || "-"),
      "Perkiraan budget: " + (moneyValue(data, "academicBudget") !== null ? "Rp " + formValue(data, "academicBudget") : "-")
    ]
  };
  if (additionalDetails[service]) lines.push(...additionalDetails[service]);
  lines.push("", "Mohon informasi ketersediaan jadwal dan estimasi harga. Terima kasih.");
  return lines.join("\n");
}

if (form) {
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const data = new FormData(form);
    const service = formValue(data, "service");
    const message = makeWhatsAppMessage(data);
    const whatsappUrl = "https://wa.me/" + whatsappBusinessNumber + "?text=" + encodeURIComponent(message);

    if (whatsappFallback) {
      whatsappFallback.href = whatsappUrl;
      whatsappFallback.hidden = true;
    }
    if (!supabase) {
      if (feedback) feedback.textContent = "Database belum dikonfigurasi. Isi URL dan anon/publishable key Supabase di supabase-config.js terlebih dahulu.";
      if (whatsappFallback) whatsappFallback.hidden = false;
      return;
    }

    const submitButton = form.querySelector('button[type="submit"]');
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = "Menyimpan pesanan...";
    }
    if (feedback) feedback.textContent = "Sedang menyimpan pesanan dengan aman...";

    const extraDetails = {};
    if (service === "Buket") {
      extraDetails.buket = {
        type: formValue(data, "buketType"),
        color: formValue(data, "buketColor"),
        contents: formValue(data, "buketContents"),
        deadline: formValue(data, "buketDeadline") || null,
        request: formValue(data, "buketRequest"),
        estimated_budget: moneyValue(data, "buketBudget")
      };
    } else if (service === "Craft") {
      extraDetails.craft = {
        type: formValue(data, "craftType"),
        size: formValue(data, "craftSize"),
        quantity: formValue(data, "craftQty") ? Number(formValue(data, "craftQty")) : null,
        material: formValue(data, "craftMaterial"),
        deadline: formValue(data, "craftDeadline") || null,
        request: formValue(data, "craftRequest"),
        estimated_budget: moneyValue(data, "craftBudget")
      };
    } else if (service === "Skripsi & Jurnal") {
      extraDetails.academic = {
        service: formValue(data, "academicService"),
        document_type: formValue(data, "academicDocument"),
        deadline: formValue(data, "academicDeadline") || null,
        request: formValue(data, "academicRequest"),
        estimated_budget: moneyValue(data, "academicBudget")
      };
    }

    const payload = {
      customer_name: formValue(data, "name"),
      customer_phone: formValue(data, "phone"),
      service_type: service,
      event_date: formValue(data, "weddingDate") || null,
      seserahan_details: (service === "Seserahan" || service === "Seserahan & Mahar") ? {
        box_type: formValue(data, "boxType"),
        box_quantity: formValue(data, "boxQty") ? Number(formValue(data, "boxQty")) : null,
        flower_color: formValue(data, "flowerColor"),
        items: formValue(data, "items"),
        request: formValue(data, "seserahanRequest"),
        deadline: formValue(data, "seserahanDeadline") || null,
        estimated_budget: moneyValue(data, "seserahanBudget")
      } : {},
      mahar_details: (service === "Mahar" || service === "Seserahan & Mahar") ? {
        frame_type: formValue(data, "frameType"),
        couple_names: formValue(data, "coupleNames"),
        wedding_date: formValue(data, "weddingDate") || null,
        nominal: moneyValue(data, "nominal"),
        request: formValue(data, "maharRequest"),
        deadline: formValue(data, "maharDeadline") || null,
        estimated_budget: moneyValue(data, "maharBudget")
      } : {},
      general_notes: Object.keys(extraDetails).length ? JSON.stringify(extraDetails) : ""
    };

    try {
      const { error } = await supabase.from("bookings").insert(payload);
      if (error) throw error;
      if (feedback) feedback.textContent = "Booking berhasil disimpan! WhatsApp akan dibuka untuk mengirim detail pesanan.";
      const whatsappWindow = window.open(whatsappUrl, "_blank", "noopener");
      if (!whatsappWindow && whatsappFallback) whatsappFallback.hidden = false;
      form.reset();
      updateServiceFields();
    } catch (error) {
      console.error("Booking save failed:", error);
      if (feedback) feedback.textContent = "Pesanan belum berhasil disimpan ke database. Periksa koneksi atau hubungi admin melalui tautan WhatsApp di bawah.";
      if (whatsappFallback) whatsappFallback.hidden = false;
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.innerHTML = 'Kirim booking melalui WhatsApp <span>↗</span>';
      }
    }
  });
}
