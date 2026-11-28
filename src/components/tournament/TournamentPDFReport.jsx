import { jsPDF } from "jspdf";

/* ══════════════════════════════════════════════════════════════════
   BATTLEHUB — Official Tournament PDF Report Generator
   Official League Light Theme — 100% High Readability & Print Ready
   Style: Clean White/Slate Paper, Deep Navy Headers, BattleHub Fire Orange & Gold Accents
   ══════════════════════════════════════════════════════════════════ */

let globalBhLogo = null;

// ─── Color Palette (Official League Light Theme - High Contrast) ────
const C = {
  // Page & Backgrounds
  bg:               [255, 255, 255],     // Pure Crisp White (#FFFFFF)
  bgSubtle:         [248, 250, 252],     // Soft Slate-50 (#F8FAFC)
  card:             [255, 255, 255],     // White Card Fill
  cardAlt:          [248, 250, 252],     // Soft Slate Card Fill (#F8FAFC)
  cardBorder:       [203, 213, 225],     // High-Contrast Slate-300 Border (#CBD5E1)
  cardBorderSubtle: [226, 232, 240],     // Slate-200 Border (#E2E8F0)

  // Header & Brand Bars
  headerBg:         [15, 23, 42],        // Deep Esports Navy (#0F172A)
  headerLine:       [255, 107, 0],       // BattleHub Fire Orange (#FF6B00)
  accent:           [255, 107, 0],       // BattleHub Fire Orange (#FF6B00)
  accentGold:       [217, 119, 6],       // Rich Amber Gold (#D97706)
  cyan:             [2, 132, 199],       // Esports Cyan / Sky Blue (#0284C7)
  orange:           [255, 107, 0],       // BattleHub Fire Orange (#FF6B00)

  // Ultra High-Contrast Typography (100% Readable, Solid Dark Tones)
  textPrimary:      [0, 0, 0],           // Solid Pitch Black (#000000) - Maximum crispness & punch
  textBody:         [15, 23, 42],        // Deep Slate Navy (#0F172A) - 100% dark & readable
  textMuted:        [51, 65, 85],        // Slate-700 (#334155) - High contrast dark slate labels
  textDim:          [71, 85, 105],       // Slate-600 (#475569) - Readable hints & footers
  white:            [255, 255, 255],

  // Status Colors (Bold & Clear)
  green:            [16, 185, 129],      // Qualified / Emerald (#10B981)
  greenBg:          [236, 253, 245],     // Soft Emerald Tint (#ECFDF5)
  greenBorder:      [110, 231, 183],     // (#6EE7B7)
  greenText:        [4, 120, 87],        // Emerald-700 (#047857)

  red:              [225, 29, 72],       // Rose Red / Kills (#E11D48)
  redBg:            [255, 241, 242],     // Rose-50 (#FFF1F2)
  redBorder:        [253, 164, 175],     // (#FDA4AF)
  redText:          [190, 18, 60],       // Rose-700 (#BE123C)

  yellow:           [217, 119, 6],       // Warning / Amber (#D97706)
  yellowBg:         [254, 243, 199],     // Amber-50 (#FEF3C7)
  yellowText:       [180, 83, 9],        // Amber-700 (#B45309)

  // Podium Colors
  gold:             [217, 119, 6],       // 1st Place Amber (#D97706)
  goldBg:           [254, 243, 199],     // Amber-50
  goldBorder:       [245, 158, 11],      // Amber-500
  silver:           [51, 65, 85],        // 2nd Place Slate-700 (#334155)
  silverBg:         [241, 245, 249],     // Slate-100
  silverBorder:     [148, 163, 184],     // Slate-400
  bronze:           [180, 83, 9],        // 3rd Place Bronze (#B45309)
  bronzeBg:         [254, 242, 242],     // Warm tint
  bronzeBorder:     [252, 165, 165],

  // Tables & Lines
  divider:          [203, 213, 225],     // Slate-300 Line (#CBD5E1)
  rowOdd:           [255, 255, 255],     // Pure White (#FFFFFF)
  rowEven:          [248, 250, 252],     // Soft Slate (#F8FAFC)
  tableHeader:      [15, 23, 42],        // Deep Navy Header (#0F172A)
};

// A4 dimensions in mm
const PG = { w: 210, h: 297, m: 15 };
const CW = PG.w - PG.m * 2; // content width = 180mm

// ─── Utility Functions ───────────────────────────────────────────

function fmtDate(iso) {
  if (!iso) return "N/A";
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  } catch { return "N/A"; }
}

function fmtDateTime(iso) {
  if (!iso) return "N/A";
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) +
      " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  } catch { return "N/A"; }
}

function trunc(str, max = 30) {
  if (!str) return "";
  str = String(str);
  return str.length > max ? str.substring(0, max - 2) + ".." : str;
}

function ordinal(n) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

async function loadImageElement(url) {
  if (!url || typeof url !== "string") return null;
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        resolve(null);
      }
    }, 2500); // 2.5s safe timeout to prevent PDF from hanging

    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(img);
      }
    };
    img.onerror = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

// ─── Data Preparation ────────────────────────────────────────────

function prepareTeamData(leaderboardRows = [], registrations = []) {
  const regMap = {};
  (registrations || []).forEach(r => {
    if (!r) return;
    if (r.id) regMap[r.id] = r;
    if (r.team_leader_id) regMap[r.team_leader_id] = r;
    if (r.user_id) regMap[r.user_id] = r;
  });

  const teams = (leaderboardRows || []).map((lb, idx) => {
    if (!lb) return null;
    const reg = (lb.id && regMap[lb.id]) || (lb.user_id && regMap[lb.user_id]) || (lb.registration_id && regMap[lb.registration_id]) || {};
    const groupNum = lb.group_number !== undefined ? lb.group_number : (reg.group_number || reg.group);

    return {
      // Identity
      team_name: lb.team_name || reg.team_name || lb.player_ign || reg.team_leader_ign || "Unknown Team",
      team_logo_url: lb.team_logo_url || lb.team_logo || lb.logo_url || reg.team_logo_url || reg.team_logo || reg.logo_url || "",
      unique_id: lb.unique_id || reg.unique_id || "",
      // Leader
      leader_ign: lb.player_ign || reg.team_leader_ign || "",
      leader_uid: lb.player_uid || reg.team_leader_uid || "",
      leader_phone: reg.team_leader_phone || "",
      leader_id: lb.user_id || reg.team_leader_id || "",
      // Members
      team_members: (() => {
        let rawMembers = (lb.team_members && Array.isArray(lb.team_members) && lb.team_members.length > 0)
          ? lb.team_members
          : (Array.isArray(reg.team_members) ? reg.team_members : []);

        let members = rawMembers.map((m, i) => {
          if (!m) return { ign: `Player ${i + 1}`, uid: "-", kills: 0, isLeader: i === 0 };
          if (typeof m === "string") return { ign: m, uid: "-", kills: 0, isLeader: i === 0 };
          return {
            ign: m.ign || m.name || m.player_ign || `Player ${i + 1}`,
            uid: m.uid || m.game_id || m.in_game_id || "-",
            kills: Number(m.kills) || 0,
            isLeader: Boolean(m.isLeader || m.role === "Leader" || m.role === "Captain" || i === 0),
            avatar_url: m.avatar_url || m.avatar || m.logo_url || m.logo || m.image || m.photoURL || m.dp || ""
          };
        });

        // Compute total kills from match_results
        const rawMatchResults = Array.isArray(lb.match_results) ? lb.match_results : (Array.isArray(reg.match_results) ? reg.match_results : []);
        const matchResults = rawMatchResults.filter(Boolean);
        if (matchResults.length > 0) {
          const totalPlayerKills = {};
          matchResults.forEach(mr => {
            if (!mr) return;
            const pKills = mr.player_kills || mr.memberKills || mr.member_kills || [];
            if (Array.isArray(pKills)) {
              pKills.forEach((pk, i) => {
                if (!pk) return;
                const key = (typeof pk === "string" ? pk : pk.ign) || `P${i+1}`;
                const kVal = typeof pk === "object" ? (parseInt(pk.kills) || 0) : 0;
                totalPlayerKills[key] = (totalPlayerKills[key] || 0) + kVal;
              });
            }
          });

          members = members.map((m, i) => {
            const key = m.ign || `P${i+1}`;
            return { ...m, kills: totalPlayerKills[key] !== undefined ? totalPlayerKills[key] : (m.kills || 0) };
          });
        }

        return members;
      })(),
      // Slot & Group
      slot: reg.slot_number || reg.slot || lb.slot_number || String(idx + 1),
      group: groupNum !== undefined && groupNum !== null && String(groupNum) !== "" ? String(groupNum) : String(Math.floor(idx / 12) + 1),
      group_match_time: reg.group_match_time || lb.group_match_time || "",
      // Performance
      kills: lb.kills !== undefined ? lb.kills : (reg.total_kills || 0),
      wins: lb.wins || 0,
      points: lb.points !== undefined ? lb.points : (reg.total_points || 0),
      placement: lb.placement || 0,
      placement_points: lb.placement_points,
      rank: lb.manual_rank || lb.rank || (idx + 1),
      // Status
      status: reg.status || lb.status || "Registered",
      is_qualified: lb.is_qualified || reg.is_qualified || false,
      moved_to: lb.moved_to || reg.moved_to || "",
      stage: reg.stage || lb.stage || "",
      // Registration
      payment_status: reg.payment_status || "",
      payment_method: reg.payment_method || "",
      created_date: reg.created_date || lb.created_date || "",
      semifinal_group: reg.semifinal_group || "",
      // Match results
      match_results: (Array.isArray(lb.match_results) ? lb.match_results : (Array.isArray(reg.match_results) ? reg.match_results : [])).filter(Boolean),
      // Admin
      admin_message: lb.admin_message || "",
      is_finalized: lb.is_finalized || false,
    };
  }).filter(Boolean);

  // Sort by points desc, then wins desc, then kills desc
  teams.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.kills !== a.kills) return b.kills - a.kills;
    return (a.placement || 999) - (b.placement || 999);
  });

  // Assign computed rank
  teams.forEach((t, i) => { t.computedRank = i + 1; });

  return teams;
}

function findMVP(teams) {
  let mvp = null;
  let maxKills = 0;
  (teams || []).forEach(t => {
    if (!t) return;
    (t.team_members || []).forEach(m => {
      if (!m) return;
      const k = Number(m.kills) || 0;
      if (k > maxKills) {
        maxKills = k;
        mvp = { ign: m.ign || "Unknown", uid: m.uid || "", kills: k, team: t.team_name };
      }
    });
  });
  return mvp;
}

// ─── Drawing Helpers ─────────────────────────────────────────────

function fillBg(pdf) {
  pdf.setFillColor(...C.bg);
  pdf.rect(0, 0, PG.w, PG.h, "F");
}

function drawWatermark(pdf) {
  // Soft, elegant background watermark (does not block text)
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(54);
  pdf.setTextColor(245, 247, 250);
  pdf.text("BATTLEHUB", PG.w / 2, PG.h / 2 - 10, { align: "center", angle: 35 });
  pdf.text("OFFICIAL", PG.w / 2, PG.h / 2 + 15, { align: "center", angle: 35 });
}

function drawCard(pdf, x, y, w, h, { bg = C.card, border = C.cardBorder, radius = 1.5 } = {}) {
  pdf.setFillColor(...bg);
  pdf.setDrawColor(...border);
  pdf.setLineWidth(0.3);
  try {
    pdf.roundedRect(x, y, w, h, radius, radius, "FD");
  } catch(e) {
    pdf.rect(x, y, w, h, "FD");
  }
}

function drawPageHeader(pdf, title, pageNum) {
  // Deep Navy Header bar
  pdf.setFillColor(...C.headerBg);
  pdf.rect(0, 0, PG.w, 13, "F");
  
  // BattleHub Fire Orange bottom accent line
  pdf.setFillColor(...C.headerLine);
  pdf.rect(0, 13, PG.w, 0.8, "F");

  let brandingStartX = PG.m;

  // Render official BattleHub Logo on the left of the header bar
  if (globalBhLogo) {
    const safeBhLogo = getSafeLogoImage(globalBhLogo, "B");
    if (safeBhLogo) {
      try {
        pdf.addImage(safeBhLogo, "PNG", brandingStartX, 2.2, 8.5, 8.5);
        brandingStartX += 11;
      } catch (e) {}
    }
  }

  // BH branding
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(8.5);
  pdf.setTextColor(...C.accent);
  pdf.text("BATTLEHUB", brandingStartX, 8.5);

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(7);
  pdf.setTextColor(203, 213, 225);
  pdf.text("OFFICIAL ESPORTS", brandingStartX + 22, 8.5);

  // Section title in crisp white (centered)
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(7.5);
  pdf.setTextColor(...C.white);
  pdf.text(trunc(title, 55), PG.w / 2 + 12, 8.5, { align: "center" });

  // Page number on right
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(7);
  pdf.setTextColor(203, 213, 225);
  pdf.text("Page " + pageNum, PG.w - PG.m, 8.5, { align: "right" });
}

function drawPageFooter(pdf, pageNum) {
  pdf.setFillColor(...C.bgSubtle);
  pdf.rect(0, PG.h - 10, PG.w, 10, "F");
  pdf.setFillColor(...C.divider);
  pdf.rect(0, PG.h - 10, PG.w, 0.4, "F");

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(6);
  pdf.setTextColor(...C.textMuted);
  pdf.text(
    "BATTLEHUB OFFICIAL ESPORTS REPORT  |  Generated: " + new Date().toLocaleString("en-IN"),
    PG.w / 2, PG.h - 4, { align: "center" }
  );

  if (pageNum) {
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(...C.textBody);
    pdf.text("Page " + pageNum, PG.w - PG.m, PG.h - 4, { align: "right" });
  }
}

function initPage(pdf, headerTitle, pageNum) {
  fillBg(pdf);
  drawWatermark(pdf);
  drawPageHeader(pdf, headerTitle, pageNum);
  drawPageFooter(pdf, pageNum);
}

function drawSectionTitle(pdf, title, y) {
  // Fire Orange left accent tag
  pdf.setFillColor(...C.accent);
  pdf.rect(PG.m, y - 3, 2.5, 5, "F");

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10.5);
  pdf.setTextColor(...C.textPrimary);
  pdf.text(title, PG.m + 5, y);

  // Subtle clean divider extending from title to right margin
  const tw = pdf.getTextWidth(title);
  const lineStart = PG.m + 7 + tw;
  if (lineStart < PG.w - PG.m) {
    pdf.setDrawColor(...C.divider);
    pdf.setLineWidth(0.3);
    pdf.line(lineStart, y - 0.5, PG.w - PG.m, y - 0.5);
  }

  return y + 6;
}

function drawInfoPair(pdf, label, value, x, y, labelW = 32) {
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(7.5);
  pdf.setTextColor(...C.textMuted);
  pdf.text(label, x, y);

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(7.5);
  pdf.setTextColor(...C.textPrimary);
  pdf.text(trunc(String(value || "N/A"), 80), x + labelW, y);
}

function drawBadge(pdf, text, x, y, bgColor, textColor = C.white, borderColor = null) {
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(6.5);
  const tw = pdf.getTextWidth(text) + 6;
  pdf.setFillColor(...bgColor);
  if (borderColor) {
    pdf.setDrawColor(...borderColor);
    pdf.setLineWidth(0.2);
    try {
      pdf.roundedRect(x, y - 3.5, tw, 5, 1, 1, "FD");
    } catch(e) {
      pdf.rect(x, y - 3.5, tw, 5, "FD");
    }
  } else {
    try {
      pdf.roundedRect(x, y - 3.5, tw, 5, 1, 1, "F");
    } catch(e) {
      pdf.rect(x, y - 3.5, tw, 5, "F");
    }
  }
  pdf.setTextColor(...textColor);
  pdf.text(text, x + 3, y);
}

function drawDivider(pdf, y, color = C.divider) {
  pdf.setDrawColor(...color);
  pdf.setLineWidth(0.3);
  pdf.line(PG.m, y, PG.w - PG.m, y);
}

function getStatusTheme(status) {
  const s = (status || "").toLowerCase();
  if (s.includes("qualif")) {
    return { bg: C.greenBg, border: C.greenBorder, text: C.greenText, solid: C.green };
  }
  if (s.includes("eliminat") || s.includes("reject")) {
    return { bg: C.redBg, border: C.redBorder, text: C.redText, solid: C.red };
  }
  if (s.includes("disqualif")) {
    return { bg: C.yellowBg, border: C.yellow, text: C.yellowText, solid: C.yellow };
  }
  return { bg: [238, 242, 255], border: [199, 210, 254], text: [67, 56, 202], solid: C.cyan };
}

function getStatusColor(status) {
  return getStatusTheme(status).solid;
}

function getStatusLabel(team) {
  const s = (team.status || "Registered").toUpperCase();
  const stageStr = team.stage ? String(team.stage).toUpperCase() : "STAGE";
  
  if (s === "QUALIFIED") {
    if (team.moved_to) return "QUALIFIED FOR " + trunc(String(team.moved_to).toUpperCase(), 14);
    return "QUALIFIED";
  }
  
  if (s === "ELIMINATED" || s === "DISQUALIFIED" || s === "REJECTED") {
    return trunc(s + " IN " + stageStr, 22);
  }
  
  return s;
}

function generateDefaultTeamBadge(name = "T") {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    
    // Background Rich Deep Navy Circle
    ctx.fillStyle = "#0F172A";
    ctx.beginPath();
    ctx.arc(64, 64, 60, 0, Math.PI * 2);
    ctx.fill();
    
    // BattleHub Fire Orange Accent Ring
    ctx.strokeStyle = "#FF6B00";
    ctx.lineWidth = 6;
    ctx.stroke();

    // Text letter in Crisp Pure White
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 64px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const nameStr = String(name || "T");
    const letter = nameStr.trim().charAt(0).toUpperCase() || "T";
    ctx.fillText(letter, 64, 66);

    return canvas.toDataURL("image/png");
  } catch(e) {
    return null;
  }
}

function getSafeLogoImage(img, name) {
  if (!img) return generateDefaultTeamBadge(name);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, 128, 128);
    return canvas.toDataURL("image/png");
  } catch(e) {
    return generateDefaultTeamBadge(name);
  }
}

// ─── Table Drawing ───────────────────────────────────────────────

function drawTable(pdf, headers, rows, startX, startY, colWidths, options = {}) {
  const rowH = options.rowHeight || 6.5;
  const fs = options.fontSize || 6.5;
  const totalW = colWidths.reduce((a, b) => a + b, 0);
  let y = startY;

  // Header row - Deep Navy background with crisp white text
  pdf.setFillColor(...C.tableHeader);
  try {
    pdf.roundedRect(startX, y, totalW, rowH + 1, 1, 1, "F");
  } catch(e) {
    pdf.rect(startX, y, totalW, rowH + 1, "F");
  }

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(fs);
  pdf.setTextColor(...C.white);
  let cx = startX;
  headers.forEach((h, i) => {
    const align = options.alignRight?.includes(i) ? "right" : "left";
    const tx = align === "right" ? cx + colWidths[i] - 2 : cx + 2;
    pdf.text(String(h), tx, y + rowH * 0.7, { align });
    cx += colWidths[i];
  });
  y += rowH + 1;

  // Data rows - High contrast bold typography
  pdf.setFont("helvetica", "bold");
  rows.forEach((row, ri) => {
    const bg = ri % 2 === 0 ? C.rowOdd : C.rowEven;
    pdf.setFillColor(...bg);
    pdf.rect(startX, y, totalW, rowH, "F");

    // Subtle row divider line
    pdf.setDrawColor(...C.divider);
    pdf.setLineWidth(0.2);
    pdf.line(startX, y + rowH, startX + totalW, y + rowH);

    cx = startX;
    row.forEach((cell, ci) => {
      if (options.colorFn) {
        const clr = options.colorFn(ri, ci, cell);
        if (clr) pdf.setTextColor(...clr);
        else pdf.setTextColor(...C.textPrimary);
      } else {
        pdf.setTextColor(...C.textPrimary);
      }
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(fs);
      const align = options.alignRight?.includes(ci) ? "right" : "left";
      
      if (typeof cell === "object" && cell !== null && cell.img) {
        try {
          pdf.addImage(cell.img, 'PNG', cx + 2, y + (rowH - cell.h) / 2, cell.w, cell.h);
        } catch(e) {}
        const tx = cx + 2 + cell.w + 2;
        const maxChars = Math.floor((colWidths[ci] - cell.w - 4) / (fs * 0.22));
        pdf.setFont("helvetica", "bold");
        pdf.text(trunc(String(cell.text ?? ""), maxChars), tx, y + rowH * 0.7, { align: "left" });
      } else {
        const textVal = (typeof cell === "object" && cell !== null) ? (cell.text ?? "") : (cell ?? "");
        const tx = align === "right" ? cx + colWidths[ci] - 2 : cx + 2;
        const maxChars = Math.floor(colWidths[ci] / (fs * 0.22));
        pdf.setFont("helvetica", "bold");
        pdf.text(trunc(String(textVal), maxChars), tx, y + rowH * 0.7, { align });
      }
      cx += colWidths[ci];
    });
    y += rowH;
  });

  // Table outer border
  pdf.setDrawColor(...C.divider);
  pdf.setLineWidth(0.3);
  pdf.rect(startX, startY, totalW, y - startY, "S");

  return y;
}

// ═══════════════════════════════════════════════════════════════════
// PAGE BUILDERS
// ═══════════════════════════════════════════════════════════════════

// ─── COVER PAGE ──────────────────────────────────────────────────

function drawCoverPage(pdf, tournament, totalTeams, logoMap, selectedStage, selectedGroup) {
  const t = tournament || {};
  fillBg(pdf);
  drawWatermark(pdf);

  // Top Fire Orange Brand Bar
  pdf.setFillColor(...C.accent);
  pdf.rect(0, 0, PG.w, 4, "F");

  let y = 14;
  
  const rawBanner = t.banner_url ? (logoMap || {})[t.banner_url] : null;
  const getSafeBannerImage = (img) => {
    if (!img) return null;
    try {
      const canvas = document.createElement("canvas");
      let w = img.naturalWidth || img.width || 800;
      let h = img.naturalHeight || img.height || 400;
      if (w > 800) { h = Math.round(h * (800 / w)); w = 800; }
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      return { data: canvas.toDataURL("image/jpeg", 0.8), w, h };
    } catch(e) {
      return null;
    }
  };

  const safeBanner = getSafeBannerImage(rawBanner);
  if (safeBanner && safeBanner.data) {
    try {
      let bannerW = CW;
      let bannerH = 50;
      if (safeBanner.w && safeBanner.h) {
        const aspect = safeBanner.w / safeBanner.h;
        bannerH = CW / aspect;
        if (bannerH > 85) {
          bannerH = 85;
          bannerW = bannerH * aspect;
        }
      }
      const bannerX = PG.m + (CW - bannerW) / 2;
      
      drawCard(pdf, bannerX, y, bannerW, bannerH, { bg: C.bgSubtle, border: C.cardBorder, radius: 2 });
      pdf.addImage(safeBanner.data, "JPEG", bannerX + 0.5, y + 0.5, bannerW - 1, bannerH - 1, undefined, "FAST");
      y += bannerH + 8;
    } catch(e) {
      y = 35;
    }
  } else {
    y = 20;
    
    // Draw the new BattleHub Logo centered on Cover Page Hero
    if (globalBhLogo) {
      const safeBhLogo = getSafeLogoImage(globalBhLogo, "B");
      if (safeBhLogo) {
        try {
          pdf.addImage(safeBhLogo, "PNG", PG.w / 2 - 10, y, 20, 20);
          y += 24;
        } catch (e) {}
      }
    }

    drawCard(pdf, PG.m, y, CW, 20, { bg: C.headerBg, border: C.headerBg, radius: 2 });
    pdf.setFillColor(...C.accent);
    pdf.rect(PG.m, y, CW, 1.5, "F");

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.setTextColor(...C.accent);
    pdf.text("BATTLEHUB OFFICIAL ESPORTS TOURNAMENT REPORT", PG.w / 2, y + 9.5, { align: "center" });

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(6.5);
    pdf.setTextColor(203, 213, 225);
    pdf.text("Generated: " + new Date().toLocaleString("en-IN"), PG.w / 2, y + 15.5, { align: "center" });
    y += 26;
  }

  // Filter Subtitle if downloading specific group/stage
  if ((selectedStage && selectedStage !== "all") || (selectedGroup && selectedGroup !== "all")) {
    const stageStr = selectedStage && selectedStage !== "all" ? (selectedStage === "qualified" ? "Qualified Teams" : `Stage: ${selectedStage}`) : "";
    const groupStr = selectedGroup && selectedGroup !== "all" ? `Group ${selectedGroup}` : "";
    const filterText = [stageStr, groupStr].filter(Boolean).join(" | ");
    
    drawCard(pdf, PG.m, y, CW, 9, { bg: C.goldBg, border: C.goldBorder, radius: 1.5 });
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8.5);
    pdf.setTextColor(...C.gold);
    pdf.text(filterText.toUpperCase(), PG.w / 2, y + 6.2, { align: "center" });
    y += 14;
  }

  // Tournament Title (Bold Deep Navy Slate)
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(22);
  pdf.setTextColor(...C.textPrimary);
  const titleLines = pdf.splitTextToSize(t.title || "Tournament Report", CW);
  titleLines.forEach((line, i) => {
    pdf.text(line, PG.w / 2, y + i * 9.5, { align: "center" });
  });
  y += titleLines.length * 9.5 + 4;

  // Subtitle: Game & Mode in BattleHub Fire Orange
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.setTextColor(...C.accent);
  const subtitle = [t.game, t.mode, t.tournament_type].filter(Boolean).join("  •  ");
  pdf.text(subtitle || "Esports Tournament", PG.w / 2, y, { align: "center" });

  // Divider
  y += 8;
  pdf.setDrawColor(...C.accent);
  pdf.setLineWidth(0.8);
  pdf.line(PG.w / 2 - 25, y, PG.w / 2 + 25, y);

  // Info Grid Card
  y += 10;
  const leftX = PG.m + 8;
  const rightX = PG.w / 2 + 8;
  const gap = 8.5;

  const infoPairs = [
    ["Status", t.status || "N/A", leftX],
    ["Date", fmtDate(t.start_time || t.date_time), rightX],
    ["Total Teams", totalTeams + (t.max_teams ? " / " + t.max_teams : ""), leftX],
    ["Entry Fee", t.entry_fee === 0 || t.entry_fee === "0" || t.entry_fee === "Free" ? "FREE" : (t.entry_fee + " BH Coins"), rightX],
    ["Prize Pool", t.prize_pool ? (t.prize_pool + " BH Coins") : "N/A", leftX],
    ["Organizer", t.organizer_name || "BattleHub Official", rightX],
  ];

  const cardH = (infoPairs.length / 2) * gap + 8;
  drawCard(pdf, PG.m, y - 4, CW, cardH, { bg: C.bgSubtle, border: C.cardBorder, radius: 2 });

  infoPairs.forEach((pair, i) => {
    const row = Math.floor(i / 2);
    drawInfoPair(pdf, pair[0], pair[1], pair[2], y + row * gap + 3, 28);
  });

  y += cardH + 10;

  // Stages Section
  const stages = t.stages || ["Qualifiers", "Semifinals", "Grand Final"];
  if (stages.length > 0) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.setTextColor(...C.textPrimary);
    pdf.text("TOURNAMENT STAGES TIMELINE", PG.w / 2, y, { align: "center" });
    y += 6;

    const maxStagesPerRow = 4;
    const stageW = 38;
    const gapX = 6;
    const gapY = 13;

    stages.forEach((s, i) => {
      const row = Math.floor(i / maxStagesPerRow);
      const col = i % maxStagesPerRow;
      const stageName = typeof s === "object" ? (s.name || s.id || "Stage") : String(s);
      
      const numInRow = Math.min(maxStagesPerRow, stages.length - row * maxStagesPerRow);
      const rowStartX = PG.w / 2 - (numInRow * stageW + (numInRow - 1) * gapX) / 2;
      const sx = rowStartX + col * (stageW + gapX);
      const sy = y + row * gapY;
      
      const isActive = (t.current_stage || t.stage || "").toLowerCase().includes(stageName.toLowerCase());

      if (isActive) {
        drawCard(pdf, sx, sy, stageW, 8.5, { bg: C.accent, border: C.accent, radius: 1 });
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(6);
        pdf.setTextColor(...C.white);
      } else {
        drawCard(pdf, sx, sy, stageW, 8.5, { bg: [241, 245, 249], border: [203, 213, 225], radius: 1 });
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(6);
        pdf.setTextColor(...C.textBody);
      }

      pdf.text(trunc(stageName, 20), sx + stageW / 2, sy + 5.5, { align: "center" });

      if (col < numInRow - 1 && i < stages.length - 1) {
        pdf.setTextColor(...C.textDim);
        pdf.setFontSize(8);
        pdf.text(">", sx + stageW + 2.2, sy + 5.8);
      }
    });
    
    const timelineRows = Math.ceil(stages.length / maxStagesPerRow);
    y += timelineRows * gapY + 4;
  }

  // Prize Distribution
  const pd = t.prize_distribution;
  if (pd) {
    const val1 = Number(pd.first || pd.pos_1 || pd["1st"]) || 0;
    const val2 = Number(pd.second || pd.pos_2 || pd["2nd"]) || 0;
    const val3 = Number(pd.third || pd.pos_3 || pd["3rd"]) || 0;

    if (val1 > 0 || val2 > 0 || val3 > 0) {
      y += 4;
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(9);
      pdf.setTextColor(...C.textPrimary);
      pdf.text("OFFICIAL PRIZE DISTRIBUTION", PG.w / 2, y, { align: "center" });
      y += 6;

      const prizes = [
        { label: "1st Place", value: val1, bg: C.goldBg, border: C.goldBorder, textColor: C.gold },
        { label: "2nd Place", value: val2, bg: C.silverBg, border: C.silverBorder, textColor: C.silver },
        { label: "3rd Place", value: val3, bg: C.bronzeBg, border: C.bronzeBorder, textColor: C.bronze },
      ];

      const prizeW = 48;
      const prizeStartX = PG.w / 2 - (prizes.length * prizeW + (prizes.length - 1) * 8) / 2;

      prizes.forEach((p, i) => {
        const px = prizeStartX + i * (prizeW + 8);
        drawCard(pdf, px, y, prizeW, 16, { bg: p.bg, border: p.border, radius: 1.5 });

        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(6.5);
        pdf.setTextColor(...p.textColor);
        pdf.text(p.label.toUpperCase(), px + prizeW / 2, y + 6, { align: "center" });

        pdf.setFontSize(9.5);
        pdf.setTextColor(...C.textPrimary);
        pdf.text(String(p.value) + " Coins", px + prizeW / 2, y + 12.5, { align: "center" });
      });
    }
  }

  drawPageFooter(pdf);
}

// ─── PODIUM & MVP PAGE ──────────────────────────────────────────

function drawPodiumPage(pdf, tournament, teams, mvp, selectedStage, selectedGroup, logoMap) {
  initPage(pdf, tournament?.title || "Podium", 2);

  let y = 22;
  
  let sectionTitle = "PODIUM — TOP 3 FINISHERS";
  if ((selectedStage && selectedStage !== "all") || (selectedGroup && selectedGroup !== "all")) {
    const stageStr = selectedStage && selectedStage !== "all" ? (selectedStage === "qualified" ? "Qualified Teams" : `Stage: ${selectedStage}`) : "";
    const groupStr = selectedGroup && selectedGroup !== "all" ? `Group ${selectedGroup}` : "";
    sectionTitle += " (" + [stageStr, groupStr].filter(Boolean).join(" | ") + ")";
  }

  y = drawSectionTitle(pdf, sectionTitle, y);
  y += 4;

  const podiumData = [
    { rank: 1, label: "CHAMPION", color: C.gold, bar: [217, 119, 6], badgeBg: C.goldBg, badgeBorder: C.goldBorder },
    { rank: 2, label: "RUNNER-UP", color: C.silver, bar: [100, 116, 139], badgeBg: C.silverBg, badgeBorder: C.silverBorder },
    { rank: 3, label: "2ND RUNNER-UP", color: C.bronze, bar: [180, 83, 9], badgeBg: C.bronzeBg, badgeBorder: C.bronzeBorder },
  ];

  podiumData.forEach((p, i) => {
    const team = teams[i];
    if (!team) return;

    drawCard(pdf, PG.m, y, CW, 30, { bg: C.card, border: C.cardBorder, radius: 2 });
    
    pdf.setFillColor(...p.bar);
    try {
      pdf.roundedRect(PG.m, y, 3.5, 30, 1, 1, "F");
    } catch(e) {
      pdf.rect(PG.m, y, 3.5, 30, "F");
    }

    drawBadge(pdf, "#" + p.rank, PG.m + 7, y + 10, p.badgeBg, p.bar, p.badgeBorder);

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(6);
    pdf.setTextColor(...p.bar);
    pdf.text(p.label, PG.m + 8, y + 18);

    const rawLogo = team.team_logo_url ? logoMap[team.team_logo_url] : null;
    const logoImg = getSafeLogoImage(rawLogo, team.team_name);

    if (logoImg) {
      try {
        pdf.addImage(logoImg, "PNG", PG.m + 26, y + 6, 18, 18);
      } catch(e) {}
    }

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.setTextColor(...C.textPrimary);
    pdf.text(trunc(team.team_name, 25), PG.m + 48, y + 11);

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7.5);
    pdf.setTextColor(...C.textMuted);
    pdf.text("Captain: ", PG.m + 48, y + 17);
    const capLabelW = pdf.getTextWidth("Captain: ");
    pdf.setTextColor(...C.textPrimary);
    pdf.text(trunc(team.leader_ign, 20), PG.m + 48 + capLabelW, y + 17);

    const rx = PG.w - PG.m - 6;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(15);
    pdf.setTextColor(...C.accent);
    pdf.text(String(team.points) + " PTS", rx, y + 11, { align: "right" });

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7);
    pdf.setTextColor(...C.textBody);
    pdf.text(team.kills + " Kills  |  " + team.wins + " Booyah", rx, y + 18, { align: "right" });

    const stTheme = getStatusTheme(team.status);
    drawBadge(pdf, getStatusLabel(team), PG.m + 48, y + 24, stTheme.bg, stTheme.text, stTheme.border);

    y += 34;
  });

  if (mvp) {
    y += 4;
    y = drawSectionTitle(pdf, "MVP — MOST VALUABLE PLAYER", y);
    y += 3;

    drawCard(pdf, PG.m, y, CW, 28, { bg: C.bgSubtle, border: C.goldBorder, radius: 2 });
    
    pdf.setFillColor(...C.gold);
    try {
      pdf.roundedRect(PG.m, y, 3.5, 28, 1, 1, "F");
    } catch(e) {
      pdf.rect(PG.m, y, 3.5, 28, "F");
    }

    drawBadge(pdf, "MVP", PG.m + 7, y + 10, C.goldBg, C.gold, C.goldBorder);

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.setTextColor(...C.textPrimary);
    pdf.text(trunc(mvp.ign, 25), PG.m + 28, y + 10);

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(...C.textMuted);
    pdf.text("Team: ", PG.m + 28, y + 17);
    const teamLabelW = pdf.getTextWidth("Team: ");
    pdf.setTextColor(...C.textPrimary);
    pdf.text(trunc(mvp.team, 25), PG.m + 28 + teamLabelW, y + 17);
    if (mvp.uid) {
      pdf.setTextColor(...C.textMuted);
      pdf.text("UID: ", PG.m + 28, y + 22);
      const uidLabelW = pdf.getTextWidth("UID: ");
      pdf.setTextColor(...C.textPrimary);
      pdf.text(String(mvp.uid), PG.m + 28 + uidLabelW, y + 22);
    }

    const rx = PG.w - PG.m - 8;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(18);
    pdf.setTextColor(...C.gold);
    pdf.text(String(mvp.kills), rx, y + 12, { align: "right" });
    
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7);
    pdf.setTextColor(...C.textMuted);
    pdf.text("KILLS", rx, y + 18, { align: "right" });
  }
}

// ─── POINTS SYSTEM PAGE ───────────────────────────────────────────

function drawPointsSystemPage(pdf, tournament, pageNum) {
  initPage(pdf, tournament?.title + " — Points System", pageNum);

  let y = 26;

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.setTextColor(...C.textPrimary);
  pdf.text("OFFICIAL POINTS SYSTEM & TOURNAMENT RULES", PG.w / 2, y, { align: "center" });
  y += 12;

  // Kill Points Card
  drawCard(pdf, PG.m, y, CW, 22, { bg: C.redBg, border: C.redBorder, radius: 2 });
  pdf.setFillColor(...C.red);
  try {
    pdf.roundedRect(PG.m, y, 3.5, 22, 1, 1, "F");
  } catch(e) {
    pdf.rect(PG.m, y, 3.5, 22, "F");
  }

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.setTextColor(...C.redText);
  pdf.text("KILL POINTS", PG.m + 10, y + 9);
  
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(8.5);
  pdf.setTextColor(...C.textBody);
  pdf.text("Every individual kill secured by a team grants", PG.m + 10, y + 16);
  
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(16);
  pdf.setTextColor(...C.red);
  pdf.text("1 POINT", PG.w - PG.m - 10, y + 14, { align: "right" });

  y += 28;

  // Placement Points Card
  drawCard(pdf, PG.m, y, CW, 94, { bg: C.bgSubtle, border: C.cardBorder, radius: 2 });
  
  pdf.setFillColor(...C.headerBg);
  try {
    pdf.roundedRect(PG.m, y, CW, 10, 1.5, 1.5, "F");
  } catch(e) {
    pdf.rect(PG.m, y, CW, 10, "F");
  }

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10);
  pdf.setTextColor(...C.white);
  pdf.text("PLACEMENT POINTS MATRIX", PG.w / 2, y + 7, { align: "center" });
  y += 16;

  const placements = [
    { rank: "1st (BOOYAH)", pts: 12, c: C.gold },
    { rank: "2nd Place", pts: 9, c: C.silver },
    { rank: "3rd Place", pts: 8, c: C.bronze },
    { rank: "4th Place", pts: 7, c: C.textPrimary },
    { rank: "5th Place", pts: 6, c: C.textPrimary },
    { rank: "6th Place", pts: 5, c: C.textPrimary },
    { rank: "7th Place", pts: 4, c: C.textPrimary },
    { rank: "8th Place", pts: 3, c: C.textPrimary },
    { rank: "9th Place", pts: 2, c: C.textPrimary },
    { rank: "10th Place", pts: 1, c: C.textPrimary },
    { rank: "11th-12th Place", pts: 0, c: C.textMuted },
  ];

  const col1 = placements.slice(0, 6);
  const col2 = placements.slice(6);
  
  const drawList = (list, startX, startY) => {
    list.forEach((p, i) => {
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8.5);
      pdf.setTextColor(...p.c);
      pdf.text(p.rank, startX, startY + i * 11);
      
      pdf.setFontSize(9.5);
      pdf.setTextColor(...C.accent);
      pdf.text(p.pts + " PTS", startX + 50, startY + i * 11, { align: "right" });

      pdf.setDrawColor(...C.divider);
      pdf.setLineWidth(0.2);
      pdf.line(startX, startY + i * 11 + 3, startX + 50, startY + i * 11 + 3);
    });
  };

  drawList(col1, PG.m + 20, y + 2);
  drawList(col2, PG.w / 2 + 20, y + 2);

  y += 82;

  // Tiebreaker Rules
  y = drawSectionTitle(pdf, "OFFICIAL TIEBREAKER RULES", y);
  y += 2;

  drawCard(pdf, PG.m, y, CW, 32, { bg: C.bgSubtle, border: C.cardBorder, radius: 2 });
  
  const rules = [
    "1. Priority 1: Teams tied on total points will be ranked by TOTAL BOOYAHS (Match Wins).",
    "2. Priority 2: If still tied, the team with highest TOTAL KILLS will be ranked higher.",
    "3. Priority 3: If still tied, the team's placement in the FINAL MATCH will determine the final rank.",
  ];

  rules.forEach((r, i) => {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7.5);
    pdf.setTextColor(...C.textPrimary);
    pdf.text(r, PG.m + 8, y + 9 + (i * 8.5));
  });
}

// ─── MASTER LEADERBOARD PAGES ────────────────────────────────────

function drawLeaderboardPages(pdf, tournament, teams, startPageNum, logoMap, selectedStage, selectedGroup) {
  let pageNum = startPageNum;
  initPage(pdf, tournament?.title + " — Leaderboard", pageNum);

  let y = 22;
  
  let sectionTitle = "MASTER LEADERBOARD — ALL TEAMS STANDINGS";
  if ((selectedStage && selectedStage !== "all") || (selectedGroup && selectedGroup !== "all")) {
    const stageStr = selectedStage && selectedStage !== "all" ? (selectedStage === "qualified" ? "Qualified Teams" : `Stage: ${selectedStage}`) : "";
    const groupStr = selectedGroup && selectedGroup !== "all" ? `Group ${selectedGroup}` : "";
    sectionTitle += " (" + [stageStr, groupStr].filter(Boolean).join(" | ") + ")";
  }

  y = drawSectionTitle(pdf, sectionTitle, y);
  y += 3;

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(7);
  pdf.setTextColor(...C.textMuted);
  pdf.text("Total Teams: " + teams.length + "  |  Official Ranking: Points > Booyah > Kills > Final Placement", PG.m, y);
  y += 5;

  const headers = ["#", "TEAM NAME", "GROUP", "SLOT", "KILLS", "POS", "PTS", "BOOYAH", "STATUS"];
  const colW = [10, 44, 15, 11, 16, 16, 17, 18, 33];
  const maxRowsFirstPage = 30;
  const maxRowsNextPage = 35;

  let rowIndex = 0;
  let pageRowLimit = maxRowsFirstPage;

  while (rowIndex < teams.length) {
    if (rowIndex > 0) {
      pdf.addPage();
      pageNum++;
      initPage(pdf, tournament?.title + " — Leaderboard", pageNum);
      y = 22;
      pageRowLimit = maxRowsNextPage;
    }

    const endIndex = Math.min(rowIndex + pageRowLimit, teams.length);
    const pageRows = [];

    for (let i = rowIndex; i < endIndex; i++) {
      const t = teams[i];
      const rawLogo = t.team_logo_url ? logoMap[t.team_logo_url] : null;
      const logoImg = getSafeLogoImage(rawLogo, t.team_name);
      
      const teamNameCell = { img: logoImg, w: 4, h: 4, text: t.team_name };
      const posPoints = t.placement_points !== undefined ? t.placement_points : Math.max(0, (t.points || 0) - (t.kills || 0));
      const statusLabel = getStatusLabel(t);

      const formatGroup = (g) => {
        if (!g) return "-";
        const str = String(g).trim();
        const lower = str.toLowerCase();
        if (lower === "sf_a") return "Group A";
        if (lower === "sf_b") return "Group B";
        if (lower === "gf") return "Final";
        if (lower.startsWith("g_")) return "Group " + str.substring(2);
        if (lower.startsWith("group")) return str.charAt(0).toUpperCase() + str.slice(1);
        if (/^\d+$/.test(str)) return "Group " + str;
        return str;
      };

      pageRows.push([
        "#" + t.computedRank,
        teamNameCell,
        formatGroup(t.group),
        t.slot || "-",
        String(t.kills),
        String(posPoints),
        String(t.points),
        String(t.wins),
        trunc(statusLabel, 18),
      ]);
    }

    y = drawTable(pdf, headers, pageRows, PG.m, y, colW, {
      rowHeight: 6.2,
      fontSize: 6,
      alignRight: [4, 5, 6, 7],
      colorFn: (ri, ci, cell) => {
        if (ci === 8) {
          const t = teams[rowIndex + ri];
          return getStatusColor(t?.status);
        }
        if (ci === 0) return C.accent;
        if (ci === 6) return C.accent;
        return null;
      }
    });

    rowIndex = endIndex;
  }

  return pageNum;
}

// ─── TEAM DETAIL PAGE ────────────────────────────────────────────

function drawTeamDetailPage(pdf, tournament, team, teamIndex, totalTeams, pageNum, logoMap) {
  initPage(pdf, tournament?.title + " — Team #" + teamIndex, pageNum);

  let y = 20;

  // ── Team Header Card ──
  drawCard(pdf, PG.m, y, CW, 30, { bg: C.card, border: C.cardBorder, radius: 2 });
  
  const stTheme = getStatusTheme(team.status);
  pdf.setFillColor(...stTheme.solid);
  try {
    pdf.roundedRect(PG.m, y, 3.5, 30, 1, 1, "F");
  } catch(e) {
    pdf.rect(PG.m, y, 3.5, 30, "F");
  }

  const rankBadgeBg = team.computedRank === 1 ? C.goldBg : (team.computedRank === 2 ? C.silverBg : (team.computedRank === 3 ? C.bronzeBg : [241, 245, 249]));
  const rankBadgeBorder = team.computedRank === 1 ? C.goldBorder : (team.computedRank === 2 ? C.silverBorder : (team.computedRank === 3 ? C.bronzeBorder : C.cardBorder));
  const rankTextColor = team.computedRank === 1 ? C.gold : (team.computedRank === 2 ? C.silver : (team.computedRank === 3 ? C.bronze : C.textPrimary));
  
  drawBadge(pdf, "#" + team.computedRank, PG.m + 7, y + 10, rankBadgeBg, rankTextColor, rankBadgeBorder);
  
  const rawLogo = team.team_logo_url ? logoMap[team.team_logo_url] : null;
  const logoImg = getSafeLogoImage(rawLogo, team.team_name);
  let textStartX = PG.m + 25;
  if (logoImg) {
    try {
      pdf.addImage(logoImg, 'PNG', textStartX, y + 5, 14, 14);
      textStartX += 18;
    } catch(e) {}
  }

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(13);
  pdf.setTextColor(...C.textPrimary);
  pdf.text(trunc(team.team_name, 25), textStartX, y + 10);

  if (team.unique_id) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(6.5);
    pdf.setTextColor(...C.cyan);
    pdf.text("ID: " + team.unique_id, textStartX, y + 16);
  }

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(6.5);
  pdf.setTextColor(...C.textMuted);
  pdf.text("Team " + teamIndex + " of " + totalTeams, textStartX, y + 22);

  const rx = PG.w - PG.m - 6;
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(17);
  pdf.setTextColor(...C.accent);
  pdf.text(String(team.points) + " PTS", rx, y + 11, { align: "right" });

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(7);
  pdf.setTextColor(...C.textBody);
  pdf.text(team.kills + " Kills  |  " + team.wins + " Booyah", rx, y + 18, { align: "right" });

  drawBadge(pdf, getStatusLabel(team), PG.w - PG.m - pdf.getTextWidth(getStatusLabel(team)) - 10, y + 25, stTheme.bg, stTheme.text, stTheme.border);

  y += 34;

  // ── Registration Details ──
  y = drawSectionTitle(pdf, "REGISTRATION DETAILS", y);
  y += 2;

  const regStartY = y;
  drawCard(pdf, PG.m, regStartY, CW, 20, { bg: C.bgSubtle, border: C.cardBorder, radius: 1.5 });
  
  const leftX = PG.m + 6;
  const rightX = PG.w / 2 + 6;

  drawInfoPair(pdf, "Leader IGN", team.leader_ign, leftX, regStartY + 4.5, 26);
  drawInfoPair(pdf, "Leader UID", team.leader_uid || "N/A", rightX, regStartY + 4.5, 26);
  const maskedPhone = team.leader_phone && team.leader_phone.length >= 2
    ? "*".repeat(team.leader_phone.length > 8 ? 8 : (team.leader_phone.length - 2 > 0 ? team.leader_phone.length - 2 : 0)) + team.leader_phone.slice(-2)
    : "Hidden";

  drawInfoPair(pdf, "Phone", maskedPhone, leftX, regStartY + 8.5, 26);
  drawInfoPair(pdf, "Registered", fmtDate(team.created_date), rightX, regStartY + 8.5, 26);
  drawInfoPair(pdf, "Slot", team.slot ? "Slot #" + team.slot : "N/A", leftX, regStartY + 12.5, 26);
  
  const formatGroup = (g) => {
    if (!g) return "N/A";
    const str = String(g).trim();
    const lower = str.toLowerCase();
    if (lower === "sf_a") return "Group A";
    if (lower === "sf_b") return "Group B";
    if (lower === "gf") return "Final";
    if (lower.startsWith("g_")) return "Group " + str.substring(2);
    if (lower.startsWith("group")) return str.charAt(0).toUpperCase() + str.slice(1);
    if (/^\d+$/.test(str)) return "Group " + str;
    return str;
  };
  
  drawInfoPair(pdf, "Group", formatGroup(team.group), rightX, regStartY + 12.5, 26);
  drawInfoPair(pdf, "Payment", (team.payment_status || "N/A") + " (" + (team.payment_method || "N/A") + ")", leftX, regStartY + 16.5, 26);
  drawInfoPair(pdf, "Match Time", fmtDateTime(team.group_match_time), rightX, regStartY + 16.5, 26);

  y = regStartY + 23;

  // ── Tournament Status & Stage Journey ──
  y = drawSectionTitle(pdf, "TOURNAMENT STATUS & STAGE JOURNEY", y);
  y += 2;

  const stages = tournament?.stages || ["Qualifiers", "Semifinals", "Grand Final"];
  const teamStage = (team.stage || "").toLowerCase();
  const teamStatus = (team.status || "Registered").toUpperCase();

  const maxStagesPerRow = 4;
  const timelineRows = Math.ceil(stages.length / maxStagesPerRow);
  const stageCardH = (timelineRows * 13) + 12;
  
  drawCard(pdf, PG.m, y, CW, stageCardH, { bg: C.card, border: C.cardBorder, radius: 1.5 });

  pdf.setFillColor(...stTheme.solid);
  pdf.rect(PG.m, y, CW, 1.5, "F");
  y += 4;

  let currentStageIdx = stages.findIndex(s => {
    const sName = typeof s === "object" ? (s.name || s.id) : String(s);
    return sName.toLowerCase() === teamStage;
  });
  if (currentStageIdx === -1) currentStageIdx = 0;

  const stageW = 38;
  const gapX = 6;
  const gapY = 12;

  stages.forEach((s, i) => {
    const stageName = typeof s === "object" ? (s.name || s.id || "Stage") : String(s);
    const row = Math.floor(i / maxStagesPerRow);
    const col = i % maxStagesPerRow;
    const stagesInThisRow = Math.min(maxStagesPerRow, stages.length - (row * maxStagesPerRow));
    const rowStartX = PG.m + (CW - (stagesInThisRow * stageW + (stagesInThisRow - 1) * gapX)) / 2;
    const sx = rowStartX + col * (stageW + gapX);
    const sy = y + (row * gapY);
    
    let boxBg = [241, 245, 249];
    let boxBorder = [203, 213, 225];
    let textColor = C.textBody;
    
    if (i < currentStageIdx) {
      boxBg = C.greenBg;
      boxBorder = C.greenBorder;
      textColor = C.greenText;
    } else if (i === currentStageIdx) {
      if (team.is_qualified) {
        boxBg = C.greenBg;
        boxBorder = C.greenBorder;
        textColor = C.greenText;
      } else if (teamStatus === "ELIMINATED" || teamStatus === "REJECTED") {
        boxBg = C.redBg;
        boxBorder = C.redBorder;
        textColor = C.redText;
      } else if (teamStatus === "DISQUALIFIED") {
        boxBg = C.yellowBg;
        boxBorder = C.yellow;
        textColor = C.yellowText;
      } else {
        boxBg = C.accent;
        boxBorder = C.accent;
        textColor = C.white;
      }
    }

    drawCard(pdf, sx, sy, stageW, 8.5, { bg: boxBg, border: boxBorder, radius: 1 });

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(5.5);
    pdf.setTextColor(...textColor);
    pdf.text(trunc(stageName, 20), sx + stageW / 2, sy + 5.5, { align: "center" });

    if (col < maxStagesPerRow - 1 && i < stages.length - 1) {
      pdf.setTextColor(...C.textDim);
      pdf.setFontSize(8);
      pdf.text(">", sx + stageW + 2, sy + 5.5);
    }
  });

  y += (timelineRows * gapY) + 2;

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(6.5);
  
  const currentStageObj = stages[currentStageIdx];
  const currentStageText = currentStageObj ? (typeof currentStageObj === "object" ? (currentStageObj.name || currentStageObj.id || "STAGE") : String(currentStageObj)).toUpperCase() : "THIS STAGE";

  if (team.is_qualified && team.moved_to) {
    pdf.setTextColor(...C.greenText);
    pdf.text(`>> QUALIFIED for ${team.moved_to.toUpperCase()} with ${team.points} Points and ${team.kills} Kills`, PG.w / 2, y, { align: "center" });
  } else if (teamStatus === "ELIMINATED" || teamStatus === "REJECTED") {
    pdf.setTextColor(...C.redText);
    pdf.text(`>> ELIMINATED IN ${currentStageText} — Insufficient Score (${team.points} Pts, Rank #${team.computedRank})`, PG.w / 2, y, { align: "center" });
  } else if (teamStatus === "DISQUALIFIED") {
    pdf.setTextColor(...C.yellowText);
    const reason = team.admin_message || "Rule Violation";
    pdf.text(`>> DISQUALIFIED IN ${currentStageText} — Reason: ${trunc(reason, 60)}`, PG.w / 2, y, { align: "center" });
  } else {
    pdf.setTextColor(...C.textPrimary);
    pdf.text(`>> CURRENTLY IN ${currentStageText} — ${team.points} Pts, Rank #${team.computedRank}`, PG.w / 2, y, { align: "center" });
  }

  y += 5;

  // ── Player Roster ──
  y = drawSectionTitle(pdf, "SQUAD ROSTER", y);
  y += 2;

  const members = Array.isArray(team.team_members) ? team.team_members.filter(Boolean) : [];

  if (members.length > 0) {
    const cardW = (CW - 5) / 2;
    for (let i = 0; i < members.length; i += 2) {
      const pair = members.slice(i, i + 2);
      pair.forEach((m, colIdx) => {
        if (!m) return;
        const mx = PG.m + (colIdx * (cardW + 5));
        
        drawCard(pdf, mx, y, cardW, 12, { bg: C.bgSubtle, border: C.cardBorder, radius: 1 });
        
        const isLeader = Boolean(m.isLeader || m.role === "Leader" || m.role === "Captain");
        const roleBg = isLeader ? C.goldBg : [241, 245, 249];
        const roleBorder = isLeader ? C.goldBorder : C.cardBorder;
        const roleTextColor = isLeader ? C.gold : C.textBody;
        drawBadge(pdf, isLeader ? "IGL" : "P", mx + 3, y + 7.5, roleBg, roleTextColor, roleBorder);

        const avatarUrl = m.avatar_url || m.avatar || m.dp || m.photoURL;
        const rawAvatar = avatarUrl ? (logoMap || {})[avatarUrl] : null;
        const safeAvatarData = getSafeLogoImage(rawAvatar, m.in_game_name || m.name || m.ign || "P");
        
        if (safeAvatarData) {
          try {
            pdf.addImage(safeAvatarData, "PNG", mx + 13, y + 2.5, 7, 7, undefined, "FAST");
          } catch(e) {}
        } else {
          const initial = m.ign ? String(m.ign).charAt(0).toUpperCase() : "?";
          pdf.setFillColor(...C.headerBg);
          pdf.circle(mx + 16.5, y + 6, 3.5, "F");
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(5);
          pdf.setTextColor(...C.white);
          pdf.text(initial, mx + 16.5, y + 7.5, { align: "center" });
        }

        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(7.5);
        pdf.setTextColor(...C.textPrimary);
        pdf.text(trunc(m.ign || "Unknown", 18), mx + 23, y + 7.5);

        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(7);
        pdf.setTextColor(...C.red);
        pdf.text((Number(m.kills) || 0) + " KILLS", mx + cardW - 4, y + 7.5, { align: "right" });
      });
      y += 14;
    }
    const totalMemberKills = members.reduce((s, m) => s + (Number(m?.kills) || 0), 0);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(6.5);
    pdf.setTextColor(...C.textMuted);
    pdf.text("Total Squad Kills: " + totalMemberKills, PG.w - PG.m, y, { align: "right" });
    y += 4;
  } else {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7);
    pdf.setTextColor(...C.textMuted);
    pdf.text("No player roster data available.", PG.m + 5, y + 5);
    y += 9;
  }

  y += 4;

  // ── Performance Summary ──
  if (y < PG.h - 38) {
    y = drawSectionTitle(pdf, "PERFORMANCE SUMMARY", y);
    y += 2;

    const perfStartY = y;
    drawCard(pdf, PG.m, perfStartY, CW, 19, { bg: C.card, border: C.cardBorder, radius: 1.5 });

    const statW = CW / 5;
    const stats = [
      { label: "RANK", value: "#" + team.computedRank, color: C.gold },
      { label: "TOTAL POINTS", value: String(team.points), color: C.accent },
      { label: "TOTAL KILLS", value: String(team.kills), color: C.cyan },
      { label: "BOOYAH", value: String(team.wins), color: C.green },
      { label: "PLACEMENT", value: team.placement ? ordinal(team.placement) : "N/A", color: C.textBody },
    ];

    stats.forEach((s, i) => {
      const sx = PG.m + i * statW + statW / 2;
      
      if (i > 0) {
        pdf.setDrawColor(...C.cardBorderSubtle);
        pdf.setLineWidth(0.2);
        pdf.line(PG.m + i * statW, perfStartY + 3, PG.m + i * statW, perfStartY + 16);
      }

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(12);
      pdf.setTextColor(...s.color);
      pdf.text(s.value, sx, perfStartY + 8.5, { align: "center" });

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(5.5);
      pdf.setTextColor(...C.textMuted);
      pdf.text(s.label, sx, perfStartY + 14.5, { align: "center" });
    });

    y = perfStartY + 23;
  }

  // ── Match-by-Match Results ──
  const validMatches = (Array.isArray(team.match_results) ? team.match_results : []).filter(Boolean);
  if (validMatches.length > 0 && y < PG.h - 20) {
    y = drawSectionTitle(pdf, "MATCH BREAKDOWN (" + validMatches.length + " matches)", y);
    y += 2;

    const cardW = (CW - 5) / 2;
    
    for (let i = 0; i < validMatches.length; i += 2) {
      const matchPair = validMatches.slice(i, i + 2);
      if (matchPair.length === 0) continue;
      
      let maxPlayersInRow = 0;
      matchPair.forEach(mr => {
        if (!mr) return;
        const pk = Array.isArray(mr.player_kills) ? mr.player_kills.filter(Boolean) : [];
        if (pk.length > maxPlayersInRow) maxPlayersInRow = pk.length;
      });
      const pRows = Math.ceil(maxPlayersInRow / 2);
      const cardH = 16 + (pRows > 0 ? (pRows * 5) + 2 : 0);

      if (y + cardH > PG.h - 8) {
        pdf.addPage();
        pageNum++;
        initPage(pdf, tournament?.title + " — Team #" + teamIndex + " (Matches)", pageNum);
        y = 22;
      }

      matchPair.forEach((mr, colIdx) => {
        if (!mr) return;
        const mx = PG.m + (colIdx * (cardW + 5));
        const isBooyah = mr.placement === 1;

        drawCard(pdf, mx, y, cardW, cardH, { bg: C.bgSubtle, border: C.cardBorder, radius: 1 });
        
        pdf.setFillColor(...(isBooyah ? C.gold : C.accent));
        pdf.rect(mx, y, 1.5, cardH, "F");

        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(7);
        pdf.setTextColor(...C.textPrimary);
        pdf.text("Match " + (mr.match_number || (i + colIdx + 1)), mx + 4, y + 5);

        pdf.setFontSize(6.5);
        pdf.setTextColor(...(isBooyah ? C.gold : C.textMuted));
        pdf.text(isBooyah ? "Booyah" : "Rank #" + (mr.placement || "?"), mx + cardW - 4, y + 5, { align: "right" });

        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(6);
        pdf.setTextColor(...C.textMuted);
        pdf.text("Kills:", mx + 4, y + 9);
        
        pdf.setFont("helvetica", "bold");
        pdf.setTextColor(...C.red);
        pdf.text(String(mr.kills || 0), mx + 12, y + 9);

        pdf.setFont("helvetica", "bold");
        pdf.setTextColor(...C.textMuted);
        pdf.text("Pts:", mx + cardW - 14, y + 9, { align: "right" });

        pdf.setFont("helvetica", "bold");
        pdf.setTextColor(...C.accent);
        pdf.text(String(mr.points || 0), mx + cardW - 4, y + 9, { align: "right" });

        pdf.setDrawColor(...C.divider);
        pdf.setLineWidth(0.2);
        pdf.line(mx + 4, y + 11, mx + cardW - 4, y + 11);

        const pKills = Array.isArray(mr.player_kills) ? mr.player_kills.filter(Boolean) : [];
        if (pKills.length > 0) {
          const pkColW = (cardW - 8) / 2;
          pKills.forEach((pk, pkIdx) => {
            if (!pk) return;
            const pkCol = pkIdx % 2;
            const pkRow = Math.floor(pkIdx / 2);
            const px = mx + 4 + (pkCol * pkColW);
            const py = y + 15 + (pkRow * 5);
            const pName = typeof pk === "string" ? pk : (pk.ign || pk.name || "Player");
            const pKillsVal = typeof pk === "object" ? (Number(pk.kills) || 0) : 0;

            pdf.setFont("helvetica", "bold");
            pdf.setFontSize(5);
            pdf.setTextColor(...C.textBody);
            pdf.text(trunc(pName, 12), px, py);

            pdf.setFont("helvetica", "bold");
            pdf.setTextColor(...C.red);
            pdf.text(pKillsVal + " Kills", px + pkColW - 2, py, { align: "right" });
          });
        } else {
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(5);
          pdf.setTextColor(...C.textMuted);
          pdf.text("No player data.", mx + 4, y + 15);
        }
      });
      
      y += cardH + 2;
    }
  }

  return pageNum;
}

// ─── VERIFICATION PAGE ───────────────────────────────────────────

function drawVerificationPage(pdf, tournament, totalTeams, totalPages, pageNum) {
  initPage(pdf, "Official Document", pageNum);

  let y = 35;
  
  let numericId = "896063";
  if (tournament?.created_date) {
    const timeMs = new Date(tournament.created_date).getTime();
    if (!isNaN(timeMs)) numericId = String(timeMs).slice(-6);
  } else if (tournament?.id) {
    const clean = String(tournament.id).replace(/\D/g, "");
    if (clean.length >= 6) numericId = clean.slice(-6);
    else if (clean.length > 0) numericId = clean.padStart(6, "0");
  }

  // Draw centered certificate frame
  drawCard(pdf, PG.m + 15, y, CW - 30, 150, { bg: C.bgSubtle, border: C.cardBorder, radius: 2 });

  pdf.setFillColor(...C.accent);
  pdf.rect(PG.m + 15, y, CW - 30, 2.5, "F");

  y += 10;

  // Official BattleHub Logo at top of Authenticity Certificate
  if (globalBhLogo) {
    const safeBhLogo = getSafeLogoImage(globalBhLogo, "B");
    if (safeBhLogo) {
      try {
        pdf.addImage(safeBhLogo, "PNG", PG.w / 2 - 8, y, 16, 16);
        y += 19;
      } catch (e) {
        y += 5;
      }
    } else {
      y += 5;
    }
  } else {
    y += 5;
  }

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(13);
  pdf.setTextColor(...C.textPrimary);
  pdf.text("OFFICIAL AUTHENTICITY CERTIFICATE", PG.w / 2, y, { align: "center" });

  y += 7;
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(7.5);
  pdf.setTextColor(...C.textMuted);
  pdf.text("This document is an officially verified tournament booklet generated by BattleHub.", PG.w / 2, y, { align: "center" });

  y += 11;

  const cx = PG.w / 2 - 35;
  const vPairs = [
    ["Tournament", tournament?.title || "N/A"],
    ["Tournament ID", "#" + numericId],
    ["Game", tournament?.game || "N/A"],
    ["Total Teams", String(totalTeams)],
    ["Total Pages", String(totalPages)],
    ["Generated On", new Date().toLocaleString("en-IN")],
    ["Issuer", "BattleHub Esports Platform"],
  ];

  vPairs.forEach((vp, i) => {
    drawInfoPair(pdf, vp[0], vp[1], cx, y + i * 8.5, 34);
  });

  y += vPairs.length * 8.5 + 10;

  drawBadge(pdf, "✓ BATTLEHUB VERIFIED DOCUMENT", PG.w / 2 - 32, y, C.greenBg, C.greenText, C.greenBorder);

  y += 10;

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(6);
  pdf.setTextColor(...C.textMuted);
  const policyText = "This document is the intellectual property of BattleHub. Any unauthorized alteration, forgery, \nor misrepresentation of this document's contents is strictly prohibited and subject to administrative action. \nThis document is computer-generated and does not require a physical signature.";
  pdf.text(policyText, PG.w / 2, y, { align: "center" });
}

// ═══════════════════════════════════════════════════════════════════
// MAIN BUILD FUNCTION
// ═══════════════════════════════════════════════════════════════════

export async function buildTournamentPDFDocument({
  tournament,
  leaderboardRows = [],
  registrations = [],
  matches = [],
  selectedStage = "all",
  selectedGroup = "all",
  onProgress = () => {}
}) {
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  let teams = prepareTeamData(leaderboardRows, registrations);

  if (!leaderboardRows || leaderboardRows.length === 0) {
    if (selectedStage && selectedStage !== "all" && selectedStage !== "qualified") {
      const stagesList = (tournament?.stages || []).map((st, i) => {
        if (typeof st === 'string') return { id: st.toLowerCase().replace(/[^a-z0-9]+/g, '_'), name: st };
        return { id: st.id || `stage_${i}`, name: st.name || st.id || `Stage ${i+1}` };
      });
      const stObj = stagesList.find(s => s.id === selectedStage || s.name === selectedStage);
      const targetName = (stObj?.name || selectedStage).toLowerCase();
      const targetId = (stObj?.id || selectedStage).toLowerCase();

      teams = teams.filter(t => {
        const tStage = (t.stage || "").toLowerCase();
        if (!tStage) return false;
        return tStage.includes(targetName) || targetName.includes(tStage) ||
               tStage.includes(targetId) || targetId.includes(tStage);
      });
    } else if (selectedStage === "qualified") {
      teams = teams.filter(t => t.is_qualified || (t.status || "").toLowerCase() === "qualified");
    }

    if (selectedGroup && selectedGroup !== "all") {
      teams = teams.filter(t => 
        String(t.group) === String(selectedGroup) || 
        String(t.semifinal_group) === String(selectedGroup)
      );
    }
  }

  const mvp = findMVP(teams);
  const totalTeams = teams.length;
  
  // Always load the official new logo from /logo.png
  try {
    globalBhLogo = await loadImageElement("/logo.png");
    if (!globalBhLogo && typeof window !== "undefined" && window.location?.origin) {
      globalBhLogo = await loadImageElement(window.location.origin + "/logo.png");
    }
  } catch(e) {
    globalBhLogo = null;
  }

  const logoMap = {};
  const uniqueUrls = new Set(teams.map(t => t.team_logo_url).filter(Boolean));
  if (tournament?.banner_url) uniqueUrls.add(tournament.banner_url);
  
  teams.forEach(t => {
    if (!t) return;
    (t.team_members || []).forEach(m => {
      if (!m) return;
      const avatar = m.avatar_url || m.avatar || m.dp || m.photoURL;
      if (avatar) uniqueUrls.add(avatar);
    });
  });

  const uniqueUrlsArr = [...uniqueUrls];
  const BATCH_SIZE = 100;
  
  for (let i = 0; i < uniqueUrlsArr.length; i += BATCH_SIZE) {
    const batch = uniqueUrlsArr.slice(i, i + BATCH_SIZE);
    const loadPct = Math.round((i / uniqueUrlsArr.length) * 10) + 5;
    onProgress({ 
      page: 0, 
      totalPages: 10, 
      percentage: loadPct, 
      estimatedMb: "1.2", 
      remainingSec: 2, 
      title: "Optimizing Team Logos..." 
    });

    await Promise.all(batch.map(async (url) => {
      try {
        const img = await loadImageElement(url);
        if (img) logoMap[url] = img;
      } catch (e) {}
    }));
  }

  const estimatedLeaderboardPages = Math.ceil(Math.max(0, teams.length - 30) / 35) + 1;
  const estimatedTotalPages = 3 + estimatedLeaderboardPages + teams.length + 1;

  let pageNum = 1;
  const startTime = Date.now();

  const emit = (currentPage, title) => {
    const elapsedSec = (Date.now() - startTime) / 1000;
    const progressFraction = Math.max(0.01, currentPage / estimatedTotalPages);
    const estTotalSec = elapsedSec / progressFraction;
    const remainingSec = Math.max(0, Math.round(estTotalSec - elapsedSec));
    const percentage = Math.min(99, Math.round(progressFraction * 100));
    const estimatedMb = (currentPage * 0.08).toFixed(1);

    onProgress({
      page: currentPage,
      totalPages: estimatedTotalPages,
      percentage,
      estimatedMb,
      remainingSec,
      title
    });
  };

  // ── PAGE 1: Cover Page ──
  emit(1, "Drawing Cover Page...");
  drawCoverPage(pdf, tournament, totalTeams, logoMap, selectedStage, selectedGroup);

  // ── PAGE 2: Points System & Rules ──
  pdf.addPage();
  pageNum++;
  emit(pageNum, "Drawing Points System...");
  drawPointsSystemPage(pdf, tournament, pageNum);

  // ── PAGE 3: Podium & MVP ──
  pdf.addPage();
  pageNum++;
  emit(pageNum, "Drawing Podium & MVP...");
  drawPodiumPage(pdf, tournament, teams, mvp, selectedStage, selectedGroup, logoMap);

  // ── PAGE 4+: Master Leaderboard ──
  pdf.addPage();
  pageNum++;
  emit(pageNum, "Drawing Master Leaderboard...");
  pageNum = drawLeaderboardPages(pdf, tournament, teams, pageNum, logoMap, selectedStage, selectedGroup);

  // ── TEAM DETAIL PAGES ──
  for (let i = 0; i < teams.length; i++) {
    pdf.addPage();
    pageNum++;
    emit(pageNum, "Team " + (i + 1) + "/" + totalTeams + ": " + trunc(teams[i].team_name, 20));
    drawTeamDetailPage(pdf, tournament, teams[i], i + 1, totalTeams, pageNum, logoMap);

    if (i % 10 === 9) {
      await new Promise(r => setTimeout(r, 0));
    }
  }

  // ── VERIFICATION PAGE ──
  pdf.addPage();
  pageNum++;
  emit(pageNum, "Adding Verification...");
  drawVerificationPage(pdf, tournament, totalTeams, pageNum, pageNum);

  // Final progress
  onProgress({
    page: pageNum,
    totalPages: pageNum,
    percentage: 100,
    estimatedMb: (pageNum * 0.08).toFixed(1),
    remainingSec: 0,
    title: "Complete!"
  });

  return pdf;
}

// ═══════════════════════════════════════════════════════════════════
// EXPORT FUNCTIONS
// ═══════════════════════════════════════════════════════════════════

export async function generateTournamentPDF(props) {
  const pdf = await buildTournamentPDFDocument(props);
  const titleSlug = (props.tournament?.title || "tournament").toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const fileName = `${titleSlug}_esports_report.pdf`;

  // 1. Check Android WebBridge (for Android App WebView wrapper)
  if (typeof window !== "undefined" && window.AndroidBridge && typeof window.AndroidBridge.downloadBase64 === "function") {
    try {
      const dataUri = pdf.output("datauristring");
      window.AndroidBridge.downloadBase64(dataUri, "application/pdf", fileName);
      return pdf;
    } catch (bridgeErr) {
      console.warn("AndroidBridge download failed, falling back to browser download", bridgeErr);
    }
  }

  // 2. Standard Browser Download via Blob URL + fallback to pdf.save
  try {
    const blob = pdf.output("blob");
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = fileName;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    }, 2000);
  } catch (err) {
    console.warn("Blob download failed, falling back to pdf.save()", err);
    pdf.save(fileName);
  }

  return pdf;
}

export async function getTournamentPDFFile(props) {
  const pdf = await buildTournamentPDFDocument(props);
  const pdfBlob = pdf.output("blob");
  const titleSlug = (props.tournament?.title || "tournament").toLowerCase().replace(/[^a-z0-9]+/g, "_");
  return new File([pdfBlob], `${titleSlug}_esports_report.pdf`, { type: "application/pdf" });
}

export async function generateLeaderboardPosterPNG({ tournament, leaderboardRows = [] }) {
  return new Promise((resolve, reject) => {
    try {
      const width = 1080;
      const height = 1350;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");

      if (!ctx) {
        throw new Error("Canvas context 2D not supported");
      }

      // 1. Dark Gradient Background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, "#080c14");
      bgGrad.addColorStop(0.5, "#0d131f");
      bgGrad.addColorStop(1, "#05080f");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle accent glow
      const radial = ctx.createRadialGradient(width / 2, 120, 50, width / 2, 120, 500);
      radial.addColorStop(0, "rgba(255, 107, 0, 0.2)");
      radial.addColorStop(1, "rgba(255, 107, 0, 0)");
      ctx.fillStyle = radial;
      ctx.fillRect(0, 0, width, 600);

      // 2. Header Branding
      ctx.fillStyle = "#FF6B00";
      ctx.font = "bold 26px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("★ BATTLEHUB OFFICIAL ESPORTS ★", width / 2, 70);

      // Tournament Title
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "900 48px sans-serif";
      const title = (tournament?.title || "OFFICIAL STANDINGS").toUpperCase();
      ctx.fillText(title.length > 32 ? title.substring(0, 32) + "..." : title, width / 2, 135);

      // Stage & Date subheader
      ctx.fillStyle = "#94A3B8";
      ctx.font = "600 22px sans-serif";
      const stage = tournament?.stage ? `Stage: ${tournament.stage}` : "Grand Finals";
      const dateStr = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      ctx.fillText(`${stage} • Live Leaderboard • ${dateStr}`, width / 2, 175);

      // Decorative divider
      ctx.strokeStyle = "rgba(255, 107, 0, 0.4)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(120, 205);
      ctx.lineTo(width - 120, 205);
      ctx.stroke();

      // 3. Table Header Bar
      const tableTop = 240;
      const rowHeight = 76;
      ctx.fillStyle = "#1E293B";
      ctx.roundRect(80, tableTop, width - 160, 50, 10);
      ctx.fill();

      ctx.font = "bold 20px sans-serif";
      ctx.fillStyle = "#CBD5E1";
      ctx.textAlign = "center";
      ctx.fillText("RANK", 150, tableTop + 33);
      ctx.textAlign = "left";
      ctx.fillText("TEAM / PLAYER", 240, tableTop + 33);
      ctx.textAlign = "center";
      ctx.fillText("KILLS", 780, tableTop + 33);
      ctx.fillText("PTS", 920, tableTop + 33);

      // 4. Rows (Top 10)
      const rows = leaderboardRows.slice(0, 10);
      let y = tableTop + 65;

      rows.forEach((row, idx) => {
        const rank = idx + 1;
        const isPodium = rank <= 3;
        
        // Row Card Background
        ctx.fillStyle = rank % 2 === 0 ? "rgba(30, 41, 59, 0.5)" : "rgba(15, 23, 42, 0.7)";
        if (rank === 1) ctx.fillStyle = "rgba(217, 119, 6, 0.15)";
        else if (rank === 2) ctx.fillStyle = "rgba(148, 163, 184, 0.12)";
        else if (rank === 3) ctx.fillStyle = "rgba(180, 83, 9, 0.12)";
        
        ctx.roundRect(80, y, width - 160, rowHeight - 8, 12);
        ctx.fill();

        // Border
        ctx.strokeStyle = rank === 1 ? "#F59E0B" : (rank === 2 ? "#94A3B8" : (rank === 3 ? "#D97706" : "rgba(51, 65, 85, 0.4)"));
        ctx.lineWidth = isPodium ? 2 : 1;
        ctx.stroke();

        // Rank Badge
        ctx.textAlign = "center";
        if (rank === 1) {
          ctx.fillStyle = "#F59E0B";
          ctx.font = "900 28px sans-serif";
          ctx.fillText("🥇 1", 150, y + 42);
        } else if (rank === 2) {
          ctx.fillStyle = "#E2E8F0";
          ctx.font = "900 28px sans-serif";
          ctx.fillText("🥈 2", 150, y + 42);
        } else if (rank === 3) {
          ctx.fillStyle = "#F97316";
          ctx.font = "900 28px sans-serif";
          ctx.fillText("🥉 3", 150, y + 42);
        } else {
          ctx.fillStyle = "#94A3B8";
          ctx.font = "bold 24px sans-serif";
          ctx.fillText(`#${rank}`, 150, y + 42);
        }

        // Team Name
        ctx.textAlign = "left";
        ctx.font = "bold 26px sans-serif";
        ctx.fillStyle = isPodium ? "#FFFFFF" : "#E2E8F0";
        const name = row.team_name || row.ign || row.name || `Team ${rank}`;
        ctx.fillText(name.length > 22 ? name.substring(0, 22) + "..." : name, 240, y + 43);

        // Kills
        ctx.textAlign = "center";
        ctx.font = "bold 24px sans-serif";
        ctx.fillStyle = "#F43F5E";
        ctx.fillText(`${row.kills || row.total_kills || 0}`, 780, y + 43);

        // Points
        ctx.font = "900 28px sans-serif";
        ctx.fillStyle = isPodium ? "#FF6B00" : "#38BDF8";
        ctx.fillText(`${row.total_points || row.points || 0}`, 920, y + 43);

        y += rowHeight;
      });

      // 5. Footer Watermark & Download QR info
      const footerY = height - 90;
      ctx.fillStyle = "rgba(255, 107, 0, 0.15)";
      ctx.roundRect(80, footerY, width - 160, 60, 10);
      ctx.fill();

      ctx.textAlign = "center";
      ctx.font = "600 20px sans-serif";
      ctx.fillStyle = "#CBD5E1";
      ctx.fillText("⚡ BattleHub — India's Premier Esports Tournament Platform • battlehub.in", width / 2, footerY + 37);

      // Trigger auto-download
      const dataUrl = canvas.toDataURL("image/png");
      const titleSlug = (tournament?.title || "tournament").toLowerCase().replace(/[^a-z0-9]+/g, "_");
      const downloadLink = document.createElement("a");
      downloadLink.download = `${titleSlug}_leaderboard_poster.png`;
      downloadLink.href = dataUrl;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      document.body.removeChild(downloadLink);

      resolve(dataUrl);
    } catch (e) {
      reject(e);
    }
  });
}

export function PDFProgressModal({ open, progress }) {
  if (!open || !progress) return null;
  const pct = Math.min(100, Math.max(0, progress.percentage || 0));

  return (
    <div className="fixed inset-0 z-[10000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-950 border border-slate-800 rounded-2xl p-6 shadow-2xl flex flex-col items-center text-center">
        <div className="w-14 h-14 rounded-full bg-orange-500/10 border border-orange-500/30 flex items-center justify-center mb-4">
          <span className="text-2xl animate-spin">⚡</span>
        </div>
        <h3 className="text-lg font-bold text-white mb-1">
          {progress.title || "Generating Document..."}
        </h3>
        <p className="text-xs text-gray-400 mb-5">
          {progress.page ? `Page ${progress.page} of ${progress.totalPages || '?'}` : "Preparing export data..."}
        </p>
        
        {/* Progress Bar */}
        <div className="w-full bg-slate-900 rounded-full h-3.5 overflow-hidden border border-slate-800 relative mb-3">
          <div 
            className="h-full bg-gradient-to-r from-orange-500 to-amber-500 transition-all duration-300 rounded-full"
            style={{ width: `${pct}%` }}
          />
        </div>
        
        <span className="text-xs font-mono text-orange-400 font-bold">{pct}%</span>
      </div>
    </div>
  );
}

