/**
 * CloudFi — Cloud Gaming Booking Platform
 * Developer: OSEK DEVELOPMENT
 * Architecture: Firebase Modular SDK (Auth, Firestore, Storage, Analytics) + LocalStorage Fallback
 * Security: Zero hardcoded admin credentials. Admin restricted to cloudfi911@gmail.com.
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-analytics.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js";

const AUTHORIZED_ADMIN_EMAIL = "cloudfi911@gmail.com";

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyC0qrdYG4yLu3FzrnvwgXhE9VufYon6yr4",
  authDomain: "gta6-a6991.firebaseapp.com",
  databaseURL: "https://gta6-a6991-default-rtdb.firebaseio.com",
  projectId: "gta6-a6991",
  storageBucket: "gta6-a6991.firebasestorage.app",
  messagingSenderId: "700056977557",
  appId: "1:700056977557:web:b879d526745f0bd0cbdb9c",
  measurementId: "G-F68Z983YJH"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
if (typeof window !== "undefined" && window.location.protocol !== "file:") {
  try {
    getAnalytics(app);
  } catch (_) {
    // Analytics optional in restricted environments
  }
}

const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

// Automatically falls back to LocalStorage if Firestore/Storage rules or offline mode block a call
let useCloudSync = true;
let currentAuthUser = null;

/* ==========================================================================
   DEFAULT DATA & LOCALSTORAGE CACHE
   ========================================================================== */
const StorageKeys = {
  PACKAGES: "cloudfi_packages_v1",
  SLOTS: "cloudfi_slots_v1",
  BOOKINGS: "cloudfi_bookings_v1"
};

const DEFAULT_PACKAGES = [
  { id: "pkg_1h", hours: 1, label: "1 Hour", price: 245 },
  { id: "pkg_2h", hours: 2, label: "2 Hours", price: 410 },
  { id: "pkg_3h", hours: 3, label: "3 Hours", price: 605 },
  { id: "pkg_4h", hours: 4, label: "4 Hours", price: 760 },
  { id: "pkg_5h", hours: 5, label: "5 Hours", price: 890 },
  { id: "pkg_6h", hours: 6, label: "6 Hours", price: 999 }
];

function getTodayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().split("T")[0];
}

const DEFAULT_SLOTS = [
  { id: "slot_1", date: getTodayISO(0), time: "04:00 PM - 06:00 PM", available: true },
  { id: "slot_2", date: getTodayISO(0), time: "08:00 PM - 10:00 PM", available: true },
  { id: "slot_3", date: getTodayISO(1), time: "02:00 PM - 05:00 PM", available: true },
  { id: "slot_4", date: getTodayISO(1), time: "09:00 PM - 12:00 AM", available: true }
];

const LocalCache = {
  initDefaults() {
    if (!localStorage.getItem(StorageKeys.PACKAGES)) {
      localStorage.setItem(StorageKeys.PACKAGES, JSON.stringify(DEFAULT_PACKAGES));
    }
    if (!localStorage.getItem(StorageKeys.SLOTS)) {
      localStorage.setItem(StorageKeys.SLOTS, JSON.stringify(DEFAULT_SLOTS));
    }
    if (!localStorage.getItem(StorageKeys.BOOKINGS)) {
      localStorage.setItem(StorageKeys.BOOKINGS, JSON.stringify([]));
    }
  },
  getPackages() {
    return JSON.parse(localStorage.getItem(StorageKeys.PACKAGES)) || DEFAULT_PACKAGES;
  },
  setPackages(list) {
    localStorage.setItem(StorageKeys.PACKAGES, JSON.stringify(list));
  },
  getSlots() {
    return JSON.parse(localStorage.getItem(StorageKeys.SLOTS)) || [];
  },
  setSlots(list) {
    localStorage.setItem(StorageKeys.SLOTS, JSON.stringify(list));
  },
  getBookings() {
    return JSON.parse(localStorage.getItem(StorageKeys.BOOKINGS)) || [];
  },
  setBookings(list) {
    localStorage.setItem(StorageKeys.BOOKINGS, JSON.stringify(list));
  }
};

/* ==========================================================================
   FIRESTORE + STORAGE DATA LAYER
   ========================================================================== */
const CloudData = {
  async syncAllFromCloud() {
    if (!useCloudSync) return;
    try {
      const [pkgSnap, slotSnap, bookSnap] = await Promise.all([
        getDocs(collection(db, "packages")),
        getDocs(collection(db, "slots")),
        getDocs(collection(db, "bookings"))
      ]);

      if (!pkgSnap.empty) {
        const pkgs = pkgSnap.docs
          .map((d) => d.data())
          .sort((a, b) => Number(a.hours) - Number(b.hours));
        LocalCache.setPackages(pkgs);
      } else {
        // Seed default packages once if collection is empty
        for (const pkg of LocalCache.getPackages()) {
          await setDoc(doc(db, "packages", pkg.id), pkg);
        }
      }

      if (!slotSnap.empty) {
        const slots = slotSnap.docs.map((d) => d.data());
        LocalCache.setSlots(slots);
      } else {
        for (const slot of LocalCache.getSlots()) {
          await setDoc(doc(db, "slots", slot.id), slot);
        }
      }

      if (!bookSnap.empty) {
        const bookings = bookSnap.docs
          .map((d) => d.data())
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
        LocalCache.setBookings(bookings);
      }
    } catch (_) {
      // Fallback to LocalStorage when rules restrict unauthenticated reads or network is offline
      useCloudSync = false;
    }
  },

  async savePackagePrice(pkg) {
    const list = LocalCache.getPackages().map((p) => (p.id === pkg.id ? pkg : p));
    LocalCache.setPackages(list);
    if (useCloudSync) {
      try {
        await setDoc(doc(db, "packages", pkg.id), pkg, { merge: true });
      } catch (_) {}
    }
  },

  async addSlot(slot) {
    const list = [...LocalCache.getSlots(), slot];
    LocalCache.setSlots(list);
    if (useCloudSync) {
      try {
        await setDoc(doc(db, "slots", slot.id), slot);
      } catch (_) {}
    }
  },

  async updateSlot(slotId, patch) {
    const list = LocalCache.getSlots().map((s) => (s.id === slotId ? { ...s, ...patch } : s));
    LocalCache.setSlots(list);
    if (useCloudSync) {
      try {
        await updateDoc(doc(db, "slots", slotId), patch);
      } catch (_) {}
    }
  },

  async removeSlot(slotId) {
    const list = LocalCache.getSlots().filter((s) => s.id !== slotId);
    LocalCache.setSlots(list);
    if (useCloudSync) {
      try {
        await deleteDoc(doc(db, "slots", slotId));
      } catch (_) {}
    }
  },

  async createBooking(booking) {
    const list = [booking, ...LocalCache.getBookings()];
    LocalCache.setBookings(list);
    if (useCloudSync) {
      try {
        await setDoc(doc(db, "bookings", booking.bookingId), booking);
      } catch (_) {}
    }
  },

  async updateBooking(bookingId, patch) {
    const list = LocalCache.getBookings().map((b) =>
      b.bookingId === bookingId ? { ...b, ...patch } : b
    );
    LocalCache.setBookings(list);
    if (useCloudSync) {
      try {
        await updateDoc(doc(db, "bookings", bookingId), patch);
      } catch (_) {}
    }
  },

  async uploadPaymentScreenshot(bookingId, file) {
    const dataUrl = await fileToDataUrl(file);
    if (!useCloudSync) return { screenshotUrl: dataUrl, screenshotDataUrl: dataUrl };

    try {
      const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const storageRef = ref(storage, `payment_receipts/${bookingId}/${safeName}`);
      await uploadBytes(storageRef, file);
      const downloadUrl = await getDownloadURL(storageRef);
      return { screenshotUrl: downloadUrl, screenshotDataUrl: dataUrl };
    } catch (_) {
      return { screenshotUrl: dataUrl, screenshotDataUrl: dataUrl };
    }
  }
};

/* ==========================================================================
   UTILITIES
   ========================================================================== */
function showToast(message) {
  const container = document.getElementById("toastContainer");
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3800);
}

function generateBookingId() {
  const num = Math.floor(100000 + Math.random() * 900000);
  return `CF-${num}`;
}

function generateAccessCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "CLOUD-";
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str == null ? "" : String(str);
  return div.innerHTML;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/* ==========================================================================
   CUSTOMER UI RENDERING
   ========================================================================== */
function renderPricing() {
  const packages = LocalCache.getPackages();
  const grid = document.getElementById("pricingGrid");
  const select = document.getElementById("bookPackage");

  grid.innerHTML = packages
    .map(
      (pkg) => `
      <div class="glass-card price-card">
        <div>
          <div class="price-duration">${escapeHtml(pkg.label)}</div>
          <div class="price-amount">৳${Number(pkg.price)}</div>
          <div class="device-tag">Play On Your Own Device</div>
        </div>
        <a href="#book-now" class="btn btn-primary btn-block select-pkg-btn" data-pkg-id="${pkg.id}">
          Select ${escapeHtml(pkg.label)}
        </a>
      </div>
    `
    )
    .join("");

  select.innerHTML = packages
    .map(
      (pkg) =>
        `<option value="${pkg.id}" data-price="${pkg.price}">${escapeHtml(pkg.label)} — ৳${pkg.price}</option>`
    )
    .join("");

  document.querySelectorAll(".select-pkg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      select.value = btn.dataset.pkgId;
      updateBookingTotal();
    });
  });

  updateBookingTotal();
}

function updateBookingTotal() {
  const select = document.getElementById("bookPackage");
  const selectedOption = select.options[select.selectedIndex];
  const price = selectedOption ? Number(selectedOption.dataset.price || 0) : 0;
  document.getElementById("bookingTotalDisplay").textContent = `৳${price}`;
}

function isSlotBooked(slotId, date) {
  return LocalCache.getBookings().some(
    (b) =>
      b.slotId === slotId &&
      b.date === date &&
      b.status !== "Rejected" &&
      b.status !== "Cancelled"
  );
}

function renderAvailableSlotsForDate(date) {
  const container = document.getElementById("availableSlotsContainer");
  const hiddenInput = document.getElementById("selectedSlotId");
  hiddenInput.value = "";

  if (!date) {
    container.innerHTML = `<p class="muted-text">Select a date to load published slots.</p>`;
    return;
  }

  const publishedSlots = LocalCache.getSlots().filter((s) => s.date === date);

  if (publishedSlots.length === 0) {
    container.innerHTML = `<p class="muted-text">No admin-published slots available for this date.</p>`;
    return;
  }

  container.innerHTML = publishedSlots
    .map((slot) => {
      const booked = isSlotBooked(slot.id, date);
      const unavailable = !slot.available || booked;
      const label = booked
        ? `${slot.time} (Booked)`
        : !slot.available
        ? `${slot.time} (Unavailable)`
        : slot.time;

      return `
        <button type="button"
          class="slot-chip ${unavailable ? "disabled" : ""}"
          data-slot-id="${slot.id}"
          ${unavailable ? "disabled" : ""}>
          ${escapeHtml(label)}
        </button>
      `;
    })
    .join("");

  container.querySelectorAll(".slot-chip:not(.disabled)").forEach((chip) => {
    chip.addEventListener("click", () => {
      container.querySelectorAll(".slot-chip").forEach((c) => c.classList.remove("selected"));
      chip.classList.add("selected");
      hiddenInput.value = chip.dataset.slotId;
    });
  });
}

/* ==========================================================================
   BOOKING, PAYMENT & STATUS TRACKER HANDLERS
   ========================================================================== */
function setupCustomerForms() {
  const bookDateInput = document.getElementById("bookDate");
  bookDateInput.min = getTodayISO(0);
  bookDateInput.value = getTodayISO(0);
  renderAvailableSlotsForDate(bookDateInput.value);

  bookDateInput.addEventListener("change", () => {
    renderAvailableSlotsForDate(bookDateInput.value);
  });

  document.getElementById("bookPackage").addEventListener("change", updateBookingTotal);

  document.getElementById("copyBkashBtn").addEventListener("click", () => {
    navigator.clipboard.writeText("01607400190");
    showToast("bKash number 01607400190 copied!");
  });

  // Step 1: Reserve Booking Slot
  document.getElementById("bookingForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("custName").value.trim();
    const email = document.getElementById("custEmail").value.trim();
    const date = bookDateInput.value;
    const pkgId = document.getElementById("bookPackage").value;
    const slotId = document.getElementById("selectedSlotId").value;

    if (!name || !email || !email.includes("@")) {
      return showToast("Please enter a valid name and email address.");
    }
    if (!date || !slotId) {
      return showToast("Please select an available admin-published time slot.");
    }
    if (isSlotBooked(slotId, date)) {
      renderAvailableSlotsForDate(date);
      return showToast("Sorry, this slot was just reserved. Please pick another slot.");
    }

    const pkg = LocalCache.getPackages().find((p) => p.id === pkgId);
    const slot = LocalCache.getSlots().find((s) => s.id === slotId);
    if (!pkg || !slot || !slot.available) {
      return showToast("Selected slot or package is no longer available.");
    }

    const bookingId = generateBookingId();
    const newBooking = {
      bookingId,
      name,
      email,
      date,
      slotId: slot.id,
      slotTime: slot.time,
      packageLabel: pkg.label,
      price: Number(pkg.price),
      status: "Pending Payment",
      paymentStatus: "Pending",
      payment: null,
      accessCode: "",
      accessGranted: false,
      createdAt: new Date().toISOString()
    };

    await CloudData.createBooking(newBooking);

    document.getElementById("generatedBookingId").textContent = bookingId;
    document.getElementById("bookingResultBox").classList.remove("hidden");
    document.getElementById("payBookingId").value = bookingId;
    document.getElementById("payAmount").value = pkg.price;

    renderAvailableSlotsForDate(date);
    showToast(`Booking ${bookingId} reserved! Submit bKash payment next.`);
  });

  // Step 2: Submit Manual bKash Payment
  document.getElementById("paymentForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const bookingId = document.getElementById("payBookingId").value.trim().toUpperCase();
    const senderNumber = document.getElementById("paySender").value.trim();
    const amount = Number(document.getElementById("payAmount").value);
    const trxId = document.getElementById("payTrxId").value.trim().toUpperCase();
    const file = document.getElementById("payScreenshot").files[0];

    if (!bookingId || !senderNumber || !trxId || !amount || !file) {
      return showToast("Please complete all payment fields and upload your screenshot.");
    }
    if (!/^01\d{9}$/.test(senderNumber)) {
      return showToast("Enter a valid 11-digit Bangladeshi bKash number (01XXXXXXXXX).");
    }

    const booking = LocalCache.getBookings().find(
      (b) => b.bookingId.toUpperCase() === bookingId
    );
    if (!booking) {
      return showToast("Booking ID not found. Please reserve a slot first.");
    }
    if (amount < booking.price) {
      return showToast(`Amount must be at least ৳${booking.price} for this package.`);
    }

    try {
      const proof = await CloudData.uploadPaymentScreenshot(booking.bookingId, file);
      const updatedPatch = {
        payment: {
          senderNumber,
          trxId,
          amount,
          screenshotUrl: proof.screenshotUrl,
          screenshotDataUrl: proof.screenshotDataUrl,
          submittedAt: new Date().toISOString()
        },
        paymentStatus: "Pending",
        status: "Under Verification"
      };

      await CloudData.updateBooking(booking.bookingId, updatedPatch);
      e.target.reset();
      showToast("Payment proof submitted! Status is now Under Verification.");
    } catch (_) {
      showToast("Failed to upload payment proof. Please try again.");
    }
  });

  // Track Booking Status
  document.getElementById("statusLookupForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const queryId = document.getElementById("lookupBookingId").value.trim().toUpperCase();
    const container = document.getElementById("statusResultContainer");
    const booking = LocalCache.getBookings().find(
      (b) => b.bookingId.toUpperCase() === queryId
    );

    container.classList.remove("hidden");
    if (!booking) {
      container.innerHTML = `<p class="muted-text">No booking found for ID <strong>${escapeHtml(queryId)}</strong>.</p>`;
      return;
    }

    const statusClass = `status-${booking.status.toLowerCase().replace(/\s+/g, "-")}`;
    const accessSection =
      booking.status === "Confirmed" && booking.accessGranted && booking.accessCode
        ? `
          <div class="access-box">
            <h4>Gaming Access Ready!</h4>
            <p>Your Dedicated Session Access Code: <strong class="copy-badge">${escapeHtml(booking.accessCode)}</strong></p>
            <small>Use this code at your scheduled time (${escapeHtml(booking.date)} | ${escapeHtml(booking.slotTime)}) on your own device.</small>
          </div>
        `
        : booking.status === "Confirmed"
        ? `<p class="muted-text" style="margin-top:10px;">Payment confirmed. Admin is preparing your session access code.</p>`
        : "";

    container.innerHTML = `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <strong>Booking ID: ${escapeHtml(booking.bookingId)}</strong>
          <span class="status-pill ${statusClass}">${escapeHtml(booking.status)}</span>
        </div>
        <p><strong>Player:</strong> ${escapeHtml(booking.name)} (${escapeHtml(booking.email)})</p>
        <p><strong>Package:</strong> ${escapeHtml(booking.packageLabel)} — ৳${booking.price} (Play On Your Own Device)</p>
        <p><strong>Scheduled Slot:</strong> ${escapeHtml(booking.date)} • ${escapeHtml(booking.slotTime)}</p>
        <p><strong>Payment Verification:</strong> ${escapeHtml(booking.paymentStatus)}</p>
        ${accessSection}
      </div>
    `;
  });
}

/* ==========================================================================
   HIDDEN ADMIN AUTHENTICATION & SECURITY GATE
   ========================================================================== */
const AdminAuth = {
  isAuthenticated() {
    const email = currentAuthUser?.email?.toLowerCase() || "";
    return email === AUTHORIZED_ADMIN_EMAIL;
  },

  async login(email, password) {
    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail !== AUTHORIZED_ADMIN_EMAIL) {
      throw new Error("Unauthorized email. Access restricted to authorized admin account.");
    }
    if (!password) {
      throw new Error("Please enter your Firebase Authentication password.");
    }

    const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
    if (!cred.user || cred.user.email.toLowerCase() !== AUTHORIZED_ADMIN_EMAIL) {
      await signOut(auth);
      throw new Error("Unauthorized account.");
    }
    currentAuthUser = cred.user;
    return true;
  },

  async logout() {
    await signOut(auth);
    currentAuthUser = null;
  }
};

function setupAdminPortal() {
  const disLink = document.getElementById("hiddenAdminTrigger");
  const loginModal = document.getElementById("adminLoginModal");
  const dashboard = document.getElementById("adminDashboardSection");
  const modeNotice = document.getElementById("adminModeNotice");

  modeNotice.textContent =
    "Secured via Firebase Authentication (gta6-a6991). Authorized account: cloudfi911@gmail.com.";

  onAuthStateChanged(auth, async (user) => {
    currentAuthUser =
      user && user.email && user.email.toLowerCase() === AUTHORIZED_ADMIN_EMAIL ? user : null;
    if (currentAuthUser) {
      await CloudData.syncAllFromCloud();
      if (!dashboard.classList.contains("hidden")) {
        renderAdminDashboard();
      }
    }
  });

  // Hidden "Dis" Footer Trigger
  disLink.addEventListener("click", (e) => {
    e.preventDefault();
    if (AdminAuth.isAuthenticated()) {
      openAdminDashboard();
    } else {
      loginModal.classList.remove("hidden");
    }
  });

  document.getElementById("closeAdminLoginBtn").addEventListener("click", () => {
    loginModal.classList.add("hidden");
  });

  document.getElementById("adminLoginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("adminEmailInput").value;
    const password = document.getElementById("adminPasswordInput").value;

    try {
      await AdminAuth.login(email, password);
      document.getElementById("adminPasswordInput").value = "";
      loginModal.classList.add("hidden");
      await CloudData.syncAllFromCloud();
      openAdminDashboard();
      showToast("Admin authenticated with Firebase.");
    } catch (err) {
      showToast(err.message || "Authentication failed.");
    }
  });

  document.getElementById("exitAdminViewBtn").addEventListener("click", () => {
    dashboard.classList.add("hidden");
    renderPricing();
    renderAvailableSlotsForDate(document.getElementById("bookDate").value);
  });

  document.getElementById("adminLogoutBtn").addEventListener("click", async () => {
    await AdminAuth.logout();
    dashboard.classList.add("hidden");
    showToast("Logged out of Admin Control Center.");
  });

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
      btn.classList.add("active");
      document.getElementById(btn.dataset.tab).classList.remove("hidden");
    });
  });

  document.getElementById("addSlotForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!AdminAuth.isAuthenticated()) return showToast("Unauthorized action blocked.");

    const date = document.getElementById("newSlotDate").value;
    const time = document.getElementById("newSlotTime").value.trim();
    if (!date || !time) return showToast("Enter both date and time window.");

    await CloudData.addSlot({
      id: "slot_" + Date.now(),
      date,
      time,
      available: true
    });
    e.target.reset();
    renderAdminDashboard();
    showToast("New booking slot published!");
  });

  document.getElementById("closeScreenshotBtn").addEventListener("click", () => {
    document.getElementById("screenshotModal").classList.add("hidden");
  });
}

function openAdminDashboard() {
  if (!AdminAuth.isAuthenticated()) {
    return showToast("Unauthorized access blocked.");
  }
  document.getElementById("adminDashboardSection").classList.remove("hidden");
  renderAdminDashboard();
}

function renderAdminDashboard() {
  if (!AdminAuth.isAuthenticated()) return;

  const bookings = LocalCache.getBookings();
  const slots = LocalCache.getSlots();
  const packages = LocalCache.getPackages();

  const confirmed = bookings.filter((b) => b.status === "Confirmed");
  const pending = bookings.filter(
    (b) => b.status === "Under Verification" || b.status === "Pending Payment"
  );
  const revenue = confirmed.reduce((sum, b) => sum + Number(b.price || 0), 0);

  document.getElementById("statTotalBookings").textContent = bookings.length;
  document.getElementById("statConfirmed").textContent = confirmed.length;
  document.getElementById("statPending").textContent = pending.length;
  document.getElementById("statRevenue").textContent = `৳${revenue}`;

  const bookingsBody = document.getElementById("adminBookingsBody");
  bookingsBody.innerHTML = bookings.length
    ? bookings
        .map((b) => {
          const payInfo = b.payment
            ? `Sender: ${escapeHtml(b.payment.senderNumber)}<br>TrxID: <strong>${escapeHtml(b.payment.trxId)}</strong><br>Paid: ৳${b.payment.amount}`
            : `<span class="muted-text">Not submitted</span>`;

          return `
            <tr>
              <td><strong>${escapeHtml(b.bookingId)}</strong></td>
              <td>${escapeHtml(b.name)}<br><small class="muted-text">${escapeHtml(b.email)}</small></td>
              <td>${escapeHtml(b.date)}<br><small>${escapeHtml(b.slotTime)}</small></td>
              <td>${escapeHtml(b.packageLabel)} (৳${b.price})</td>
              <td>${payInfo}</td>
              <td><strong>${escapeHtml(b.status)}</strong><br><small>Pay: ${escapeHtml(b.paymentStatus)}</small></td>
              <td>
                ${b.accessCode ? `<code>${escapeHtml(b.accessCode)}</code>` : `<span class="muted-text">None</span>`}
                <br><small>${b.accessGranted ? "Active" : "Revoked"}</small>
              </td>
              <td>
                <div class="action-stack">
                  ${b.payment ? `<button class="btn btn-glass btn-xs" onclick="viewPaymentProof('${b.bookingId}')">Receipt</button>` : ""}
                  <button class="btn btn-primary btn-xs" onclick="approveBooking('${b.bookingId}')">Approve</button>
                  <button class="btn btn-danger btn-xs" onclick="rejectBooking('${b.bookingId}')">Reject</button>
                  <button class="btn btn-glass btn-xs" onclick="assignAccessCode('${b.bookingId}')">Set Code</button>
                  <button class="btn btn-glass btn-xs" onclick="toggleAccess('${b.bookingId}')">${b.accessGranted ? "Revoke" : "Grant"}</button>
                  <button class="btn btn-danger btn-xs" onclick="cancelBooking('${b.bookingId}')">Cancel</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join("")
    : `<tr><td colspan="8" class="muted-text">No customer bookings yet.</td></tr>`;

  const slotsBody = document.getElementById("adminSlotsBody");
  slotsBody.innerHTML = slots.length
    ? slots
        .map(
          (s) => `
          <tr>
            <td>${escapeHtml(s.date)}</td>
            <td>${escapeHtml(s.time)}</td>
            <td>${s.available ? "Available" : "Unavailable"}</td>
            <td>
              <div class="action-stack">
                <button class="btn btn-glass btn-xs" onclick="toggleSlotAvailability('${s.id}')">
                  ${s.available ? "Set Unavailable" : "Set Available"}
                </button>
                <button class="btn btn-glass btn-xs" onclick="editSlot('${s.id}')">Edit</button>
                <button class="btn btn-danger btn-xs" onclick="deleteSlot('${s.id}')">Delete</button>
              </div>
            </td>
          </tr>
        `
        )
        .join("")
    : `<tr><td colspan="4" class="muted-text">No slots published.</td></tr>`;

  const pricingEditor = document.getElementById("adminPricingEditor");
  pricingEditor.innerHTML = packages
    .map(
      (pkg) => `
      <div class="glass-card" style="padding:18px;">
        <label>${escapeHtml(pkg.label)} Price (৳)</label>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <input type="number" id="editPrice_${pkg.id}" value="${pkg.price}" min="1" />
          <button type="button" class="btn btn-primary btn-sm" onclick="savePackagePrice('${pkg.id}')">Save</button>
        </div>
      </div>
    `
    )
    .join("");

  const customerMap = {};
  bookings.forEach((b) => {
    const key = b.email.toLowerCase();
    if (!customerMap[key]) {
      customerMap[key] = { name: b.name, email: b.email, count: 0, spent: 0 };
    }
    customerMap[key].count += 1;
    if (b.status === "Confirmed") {
      customerMap[key].spent += Number(b.price || 0);
    }
  });

  const customers = Object.values(customerMap);
  document.getElementById("adminCustomersBody").innerHTML = customers.length
    ? customers
        .map(
          (c) => `
          <tr>
            <td>${escapeHtml(c.name)}</td>
            <td>${escapeHtml(c.email)}</td>
            <td>${c.count}</td>
            <td>৳${c.spent}</td>
          </tr>
        `
        )
        .join("")
    : `<tr><td colspan="4" class="muted-text">No customer records available yet.</td></tr>`;
}

/* ==========================================================================
   ADMIN ACTIONS (Protected by AdminAuth.isAuthenticated())
   ========================================================================== */
window.viewPaymentProof = function (bookingId) {
  if (!AdminAuth.isAuthenticated()) return;
  const booking = LocalCache.getBookings().find((b) => b.bookingId === bookingId);
  if (!booking || !booking.payment) return showToast("No payment screenshot attached.");

  const imgSrc = booking.payment.screenshotUrl || booking.payment.screenshotDataUrl;
  document.getElementById("screenshotDetails").innerHTML = `
    <strong>Booking:</strong> ${escapeHtml(booking.bookingId)} |
    <strong>Sender:</strong> ${escapeHtml(booking.payment.senderNumber)} |
    <strong>TrxID:</strong> ${escapeHtml(booking.payment.trxId)} |
    <strong>Amount:</strong> ৳${booking.payment.amount}
  `;
  document.getElementById("screenshotPreviewImg").src = imgSrc;
  document.getElementById("screenshotModal").classList.remove("hidden");
};

window.approveBooking = async function (bookingId) {
  if (!AdminAuth.isAuthenticated()) return;
  const b = LocalCache.getBookings().find((item) => item.bookingId === bookingId);
  if (!b) return;

  await CloudData.updateBooking(bookingId, {
    paymentStatus: "Approved",
    status: "Confirmed",
    accessCode: b.accessCode || generateAccessCode(),
    accessGranted: true
  });
  renderAdminDashboard();
  showToast(`Booking ${bookingId} approved & access granted.`);
};

window.rejectBooking = async function (bookingId) {
  if (!AdminAuth.isAuthenticated()) return;
  await CloudData.updateBooking(bookingId, {
    paymentStatus: "Rejected",
    status: "Rejected",
    accessGranted: false
  });
  renderAdminDashboard();
  showToast(`Booking ${bookingId} rejected.`);
};

window.cancelBooking = async function (bookingId) {
  if (!AdminAuth.isAuthenticated()) return;
  await CloudData.updateBooking(bookingId, {
    status: "Cancelled",
    accessGranted: false
  });
  renderAdminDashboard();
  showToast(`Booking ${bookingId} cancelled.`);
};

window.assignAccessCode = async function (bookingId) {
  if (!AdminAuth.isAuthenticated()) return;
  const b = LocalCache.getBookings().find((item) => item.bookingId === bookingId);
  if (!b) return;

  const customCode = prompt(
    "Enter custom gaming access code (or leave blank to auto-generate):",
    b.accessCode || ""
  );
  if (customCode === null) return;

  await CloudData.updateBooking(bookingId, {
    accessCode: customCode.trim() || generateAccessCode(),
    accessGranted: true
  });
  renderAdminDashboard();
  showToast(`Access code updated for ${bookingId}.`);
};

window.toggleAccess = async function (bookingId) {
  if (!AdminAuth.isAuthenticated()) return;
  const b = LocalCache.getBookings().find((item) => item.bookingId === bookingId);
  if (!b) return;

  const nextState = !b.accessGranted;
  await CloudData.updateBooking(bookingId, { accessGranted: nextState });
  renderAdminDashboard();
  showToast(`Gaming access ${nextState ? "granted" : "revoked"} for ${bookingId}.`);
};

window.toggleSlotAvailability = async function (slotId) {
  if (!AdminAuth.isAuthenticated()) return;
  const slot = LocalCache.getSlots().find((s) => s.id === slotId);
  if (!slot) return;

  await CloudData.updateSlot(slotId, { available: !slot.available });
  renderAdminDashboard();
  showToast("Slot availability updated.");
};

window.editSlot = async function (slotId) {
  if (!AdminAuth.isAuthenticated()) return;
  const slot = LocalCache.getSlots().find((s) => s.id === slotId);
  if (!slot) return;

  const newTime = prompt("Edit slot time window:", slot.time);
  if (!newTime || !newTime.trim()) return;

  await CloudData.updateSlot(slotId, { time: newTime.trim() });
  renderAdminDashboard();
  showToast("Slot updated.");
};

window.deleteSlot = async function (slotId) {
  if (!AdminAuth.isAuthenticated()) return;
  await CloudData.removeSlot(slotId);
  renderAdminDashboard();
  showToast("Slot deleted.");
};

window.savePackagePrice = async function (pkgId) {
  if (!AdminAuth.isAuthenticated()) return;
  const input = document.getElementById(`editPrice_${pkgId}`);
  const newPrice = Number(input.value);
  if (!newPrice || newPrice <= 0) return showToast("Enter a valid price.");

  const pkg = LocalCache.getPackages().find((p) => p.id === pkgId);
  if (!pkg) return;

  await CloudData.savePackagePrice({ ...pkg, price: newPrice });
  renderPricing();
  showToast(`${pkg.label} price updated to ৳${newPrice}.`);
};

/* ==========================================================================
   INITIALIZATION
   ========================================================================== */
document.addEventListener("DOMContentLoaded", async () => {
  document.getElementById("currentYear").textContent = new Date().getFullYear();

  document.getElementById("mobileMenuBtn").addEventListener("click", () => {
    document.getElementById("navLinks").classList.toggle("open");
  });

  LocalCache.initDefaults();
  renderPricing();
  setupCustomerForms();
  setupAdminPortal();

  await CloudData.syncAllFromCloud();
  renderPricing();
  renderAvailableSlotsForDate(document.getElementById("bookDate").value);
});