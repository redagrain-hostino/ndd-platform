# Hostino.ma — NDD & ANRT Compliance Platform

Platform for managing `.ma` domain compliance, statutory ANRT identity verifications (CIN / RC Modèle J), registry transmissions (SRS / ANRT), and customer resolution tickets.

---

## 🔐 Login Credentials

| Field | Value |
| :--- | :--- |
| **Email** | `reda.grain@hostino.ma` |
| **Password** | `password123` |
| **User** | Reda Grain (Account Manager) |
| **URL** | `/login` |

---

## 🚀 Key Features

- **Dashboard (`/`)**: Monthly registration comparison analytics chart and live status KPIs.
- **NDD Verification Progress (`/domains`)**: Live compliance grid, batch SRS/ANRT operations, multi-alert system, CSV export, and clickable domain review links.
- **Document Verification (`/verifications/[id]`)**: Official Moroccan document canvas (Modèle J, CIN), 4-point statutory checklist, multi-file inspection, and resolution email launcher.
- **Transmission Queue (`/late-documents`)**: ANRT notice list regularizations and bulk ZIP downloads for SRS/ANRT.
- **Ticket Portal (`/tickets`)**: Standardized resolution email templates with automated CC (`y.berrada@hostino.com`) and fixed signature.
- **Tasks (`/tasks`)**: Daily compliance operations and reviewer task lists.

---

## 🛠️ Getting Started

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build
```

---

© 2026 Hostino.ma — All rights reserved.

