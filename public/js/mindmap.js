/**
 * Trình vẽ và xem sơ đồ tư duy bằng SVG thuần.
 *
 * Không dùng thư viện ngoài để trang nhẹ và không tải mã lạ. Sơ đồ được vẽ từ
 * dữ liệu AI (hoặc dữ liệu dự phòng đã kiểm duyệt), có thể phóng to, kéo và tải PNG.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const FONT_STACK = "Inter, 'Segoe UI', Arial, sans-serif";

const PALETTES = {
  blue: { main: "#3D8BFF", soft: "#EAF3FF", ink: "#1D4787" },
  teal: { main: "#2FA79E", soft: "#E6F6F4", ink: "#14645C" },
  violet: { main: "#7A6BF2", soft: "#F0EEFF", ink: "#4738B5" },
  rose: { main: "#E36C89", soft: "#FCECF0", ink: "#942C49" },
  amber: { main: "#E29A2F", soft: "#FFF3E0", ink: "#824D0C" },
  slate: { main: "#6F89A9", soft: "#EEF4FB", ink: "#34516F" },
};

const LAYOUT = {
  width: 1196,
  rootX: 56,
  rootW: 228,
  branchX: 346,
  branchW: 252,
  leafX: 664,
  leafW: 476,
  top: 54,
  branchGap: 24,
  leafGap: 10,
  footerH: 86,
};

let patternSequence = 0;

function svgElement(tag, attributes = {}) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined && value !== null) {
      element.setAttribute(name, String(value));
    }
  }
  return element;
}

function cleanLabel(value, maxChars = 120) {
  if (typeof value !== "string") return "";
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, maxChars);
}

function wrapText(value, maxChars, maxLines) {
  const text = cleanLabel(value);
  if (!text) return [""];
  const words = text.split(" ");
  const lines = [];
  let current = "";
  let index = 0;

  while (index < words.length) {
    const word = words[index];
    const candidate = current ? `${current} ${word}` : word;

    if (candidate.length <= maxChars) {
      current = candidate;
      index += 1;
      continue;
    }

    if (current) {
      lines.push(current);
      current = "";
      if (lines.length >= maxLines) break;
      continue;
    }

    // Từ quá dài: cắt thành nhiều đoạn để không tràn khỏi khung.
    const head = word.slice(0, maxChars);
    lines.push(head);
    const rest = word.slice(maxChars);
    words[index] = rest;
    if (!rest) index += 1;
    if (lines.length >= maxLines) break;
  }

  if (current && lines.length < maxLines) lines.push(current);
  if (!lines.length) lines.push(text.slice(0, maxChars));

  if (index < words.length) {
    const last = lines[lines.length - 1];
    lines[lines.length - 1] =
      last.length >= maxChars ? `${last.slice(0, maxChars - 1).trimEnd()}…` : `${last}…`;
  }

  return lines;
}

function normalizeMindmap(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = cleanLabel(raw.title, 90) || "Sơ đồ tư duy";
  if (!Array.isArray(raw.branches)) return null;

  const branches = raw.branches
    .slice(0, 6)
    .map((branch) => {
      if (!branch || typeof branch !== "object") return null;
      const label = cleanLabel(branch.label, 70);
      if (!label || !Array.isArray(branch.children)) return null;
      const children = branch.children
        .slice(0, 4)
        .map((child) => cleanLabel(child, 120))
        .filter(Boolean);
      if (!children.length) return null;
      const color = Object.hasOwn(PALETTES, branch.color) ? branch.color : "blue";
      return { label, color, children };
    })
    .filter(Boolean);

  if (!branches.length) return null;
  return { title, branches };
}

function addWrappedText(parent, lines, options) {
  const {
    x,
    y,
    lineHeight,
    fontSize,
    fontWeight = 500,
    fill,
    anchor = "start",
  } = options;
  const text = svgElement("text", {
    x,
    y: y - ((lines.length - 1) * lineHeight) / 2,
    fill,
    "font-family": FONT_STACK,
    "font-size": fontSize,
    "font-weight": fontWeight,
    "text-anchor": anchor,
    "dominant-baseline": "middle",
  });

  lines.forEach((line, index) => {
    const span = svgElement("tspan", {
      x,
      dy: index === 0 ? 0 : lineHeight,
    });
    span.textContent = line;
    text.appendChild(span);
  });

  parent.appendChild(text);
}

function connectorPath(x1, y1, x2, y2) {
  const distance = x2 - x1;
  const c1 = x1 + distance * 0.45;
  const c2 = x2 - distance * 0.45;
  return `M ${x1} ${y1} C ${c1} ${y1}, ${c2} ${y2}, ${x2} ${y2}`;
}

function buildMindmapSvg(map, baseWidth) {
  const groups = map.branches.map((branch) => {
    const branchLines = wrapText(branch.label, 23, 2);
    const branchHeight = Math.max(48, branchLines.length * 19 + 26);
    const leaves = branch.children.map((child) => {
      const lines = wrapText(child, 40, 2);
      return {
        lines,
        height: Math.max(42, lines.length * 18 + 22),
      };
    });
    const leavesHeight =
      leaves.reduce((total, leaf) => total + leaf.height, 0) +
      Math.max(0, leaves.length - 1) * LAYOUT.leafGap;
    return {
      branch,
      branchLines,
      branchHeight,
      leaves,
      leavesHeight,
      height: Math.max(branchHeight, leavesHeight),
    };
  });

  const contentHeight =
    groups.reduce((total, group) => total + group.height, 0) +
    Math.max(0, groups.length - 1) * LAYOUT.branchGap;
  const rootLines = wrapText(map.title, 18, 3);
  const rootHeight = Math.max(92, rootLines.length * 25 + 34);
  const contentTop = LAYOUT.top;
  const contentCenter = contentTop + contentHeight / 2;
  const rootY = contentCenter - rootHeight / 2;

  const footerTop = Math.max(contentTop + contentHeight + 34, 300);
  const height = footerTop + LAYOUT.footerH;

  const svg = svgElement("svg", {
    xmlns: SVG_NS,
    viewBox: `0 0 ${baseWidth} ${height}`,
    preserveAspectRatio: "xMidYMid meet",
    role: "img",
    "aria-label": `Sơ đồ tư duy: ${map.title}`,
  });

  const definitions = svgElement("defs");
  const patternId = `map-dots-${++patternSequence}`;
  const pattern = svgElement("pattern", {
    id: patternId,
    width: 26,
    height: 26,
    patternUnits: "userSpaceOnUse",
  });
  pattern.appendChild(svgElement("circle", { cx: 1, cy: 1, r: 1, fill: "#DDE9F8" }));
  definitions.appendChild(pattern);
  svg.appendChild(definitions);

  // Nền giấy chấm bi nhẹ + dải chân trang màu xanh rất nhạt.
  svg.appendChild(svgElement("rect", { width: baseWidth, height, fill: "#FCFDFF" }));
  svg.appendChild(
    svgElement("rect", { width: baseWidth, height, fill: `url(#${patternId})` })
  );
  svg.appendChild(
    svgElement("rect", {
      y: footerTop,
      width: baseWidth,
      height: LAYOUT.footerH,
      fill: "#F4F9FF",
    })
  );
  svg.appendChild(
    svgElement("line", {
      x1: 0,
      x2: baseWidth,
      y1: footerTop + 0.5,
      y2: footerTop + 0.5,
      stroke: "#DCE9F8",
      "stroke-width": 1,
    })
  );

  const connectorLayer = svgElement("g", { fill: "none", "stroke-linecap": "round" });
  const nodeLayer = svgElement("g");
  svg.appendChild(connectorLayer);
  svg.appendChild(nodeLayer);

  // Nối gốc → nhánh → lá.
  let groupTop = contentTop;
  for (const group of groups) {
    const palette = PALETTES[group.branch.color] || PALETTES.blue;
    const branchY = groupTop + (group.height - group.branchHeight) / 2;
    const branchCenter = branchY + group.branchHeight / 2;

    connectorLayer.appendChild(
      svgElement("path", {
        d: connectorPath(
          LAYOUT.rootX + LAYOUT.rootW,
          contentCenter,
          LAYOUT.branchX,
          branchCenter
        ),
        stroke: palette.main,
        "stroke-width": 2.2,
        "stroke-opacity": 0.72,
      })
    );

    let leafTop = groupTop + (group.height - group.leavesHeight) / 2;
    for (const leaf of group.leaves) {
      const leafCenter = leafTop + leaf.height / 2;
      connectorLayer.appendChild(
        svgElement("path", {
          d: connectorPath(
            LAYOUT.branchX + LAYOUT.branchW,
            branchCenter,
            LAYOUT.leafX,
            leafCenter
          ),
          stroke: palette.main,
          "stroke-width": 1.6,
          "stroke-opacity": 0.38,
        })
      );

      const leafGroup = svgElement("g");
      leafGroup.appendChild(
        svgElement("rect", {
          x: LAYOUT.leafX,
          y: leafTop,
          width: LAYOUT.leafW,
          height: leaf.height,
          rx: 12,
          fill: "#FFFFFF",
          stroke: "#DCE8F7",
          "stroke-width": 1,
        })
      );
      leafGroup.appendChild(
        svgElement("rect", {
          x: LAYOUT.leafX,
          y: leafTop,
          width: 4,
          height: leaf.height,
          rx: 2,
          fill: palette.main,
        })
      );
      addWrappedText(leafGroup, leaf.lines, {
        x: LAYOUT.leafX + 19,
        y: leafCenter,
        lineHeight: 18,
        fontSize: 13,
        fontWeight: 500,
        fill: "#314B6D",
      });
      nodeLayer.appendChild(leafGroup);
      leafTop += leaf.height + LAYOUT.leafGap;
    }

    const branchGroup = svgElement("g");
    branchGroup.appendChild(
      svgElement("rect", {
        x: LAYOUT.branchX,
        y: branchY,
        width: LAYOUT.branchW,
        height: group.branchHeight,
        rx: 16,
        fill: palette.soft,
        stroke: palette.main,
        "stroke-width": 1.2,
        "stroke-opacity": 0.55,
      })
    );
    addWrappedText(branchGroup, group.branchLines, {
      x: LAYOUT.branchX + 19,
      y: branchCenter,
      lineHeight: 19,
      fontSize: 14,
      fontWeight: 600,
      fill: palette.ink,
    });
    nodeLayer.appendChild(branchGroup);

    groupTop += group.height + LAYOUT.branchGap;
  }

  // Gốc sơ đồ: nền xanh đậm, chữ trắng.
  const rootGroup = svgElement("g");
  rootGroup.appendChild(
    svgElement("rect", {
      x: LAYOUT.rootX,
      y: rootY,
      width: LAYOUT.rootW,
      height: rootHeight,
      rx: 22,
      fill: "#17335B",
    })
  );
  addWrappedText(rootGroup, rootLines, {
    x: LAYOUT.rootX + LAYOUT.rootW / 2,
    y: contentCenter,
    lineHeight: 25,
    fontSize: 19,
    fontWeight: 700,
    fill: "#FFFFFF",
    anchor: "middle",
  });
  nodeLayer.appendChild(rootGroup);

  // Chân trang: lời nhắc an toàn + các số hỗ trợ.
  const footerLineOne = svgElement("text", {
    x: 56,
    y: footerTop + 32,
    fill: "#40587A",
    "font-family": FONT_STACK,
    "font-size": 13.5,
    "font-weight": 600,
    "dominant-baseline": "middle",
  });
  footerLineOne.textContent =
    "Bạn không phải một mình. Hãy nói với một người lớn mà bạn tin.";
  svg.appendChild(footerLineOne);

  const footerContacts = svgElement("text", {
    x: 56,
    y: footerTop + 57,
    fill: "#845238",
    "font-family": FONT_STACK,
    "font-size": 12.5,
    "dominant-baseline": "middle",
  });
  const contactParts = [
    { text: "111", fill: "#6F3214", weight: 700 },
    { text: " Bảo vệ trẻ em    ", fill: "#855238", weight: 400 },
    { text: "113", fill: "#6F3214", weight: 700 },
    { text: " Công an    ", fill: "#855238", weight: 400 },
    { text: "115", fill: "#6F3214", weight: 700 },
    { text: " Cấp cứu", fill: "#855238", weight: 400 },
  ];
  for (const part of contactParts) {
    const span = svgElement("tspan", {
      fill: part.fill,
      "font-weight": part.weight,
    });
    span.textContent = part.text;
    footerContacts.appendChild(span);
  }
  svg.appendChild(footerContacts);

  const footerBrand = svgElement("text", {
    x: baseWidth - 56,
    y: footerTop + 32,
    fill: "#8497B0",
    "font-family": FONT_STACK,
    "font-size": 12,
    "font-weight": 500,
    "text-anchor": "end",
    "dominant-baseline": "middle",
  });
  footerBrand.textContent = "Bạn Đồng Hành";
  svg.appendChild(footerBrand);

  return { svg, width: baseWidth, height };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export class MindmapViewer {
  constructor(dialog) {
    this.dialog = dialog;
    this.viewport = dialog.querySelector("#mapViewport");
    this.canvas = dialog.querySelector("#mapCanvas");
    this.titleElement = dialog.querySelector("#mindmapTitle");
    this.statusElement = dialog.querySelector("#mapStatus");
    this.summaryElement = dialog.querySelector("#mapTextSummary");
    this.zoomInButton = dialog.querySelector("#mapZoomIn");
    this.zoomOutButton = dialog.querySelector("#mapZoomOut");
    this.fitButton = dialog.querySelector("#mapFit");
    this.downloadButton = dialog.querySelector("#mapDownload");

    this.map = null;
    this.svg = null;
    this.base = null;
    this.view = null;
    this.drag = null;

    this._bindEvents();
  }

  _bindEvents() {
    this.zoomInButton.addEventListener("click", () => this.zoomIn());
    this.zoomOutButton.addEventListener("click", () => this.zoomOut());
    this.fitButton.addEventListener("click", () => this.resetView());
    this.downloadButton.addEventListener("click", () => {
      void this.download();
    });

    this.viewport.addEventListener("pointerdown", (event) => this._onPointerDown(event));
    this.viewport.addEventListener("pointermove", (event) => this._onPointerMove(event));
    this.viewport.addEventListener("pointerup", (event) => this._onPointerUp(event));
    this.viewport.addEventListener("pointercancel", (event) => this._onPointerUp(event));
    this.viewport.addEventListener("lostpointercapture", () => {
      this.drag = null;
      this.viewport.classList.remove("is-dragging");
    });
    this.dialog.addEventListener("close", () => {
      this.drag = null;
      this.viewport.classList.remove("is-dragging");
    });
  }

  /**
   * Mở sơ đồ. Trả về false nếu dữ liệu không hợp lệ.
   */
  open(data) {
    const map = normalizeMindmap(data);
    if (!map) return false;

    this.map = map;
    this.titleElement.textContent = map.title;
    this.summaryElement.textContent = this._buildSummary(map);

    const { svg, width, height } = buildMindmapSvg(map, LAYOUT.width);
    this.svg = svg;
    this.base = { w: width, h: height };
    this.view = { x: 0, y: 0, w: width, h: height };
    this.dialog.style.setProperty("--map-aspect", `${width} / ${height}`);
    this.canvas.replaceChildren(svg);
    this._applyView();
    this._setStatus("Dùng các nút bên dưới để xem rõ hơn hoặc tải ảnh.");
    this.viewport.classList.remove("is-dragging");
    this._updateControls();

    if (!this.dialog.open) {
      this.dialog.showModal();
    }
    return true;
  }

  _buildSummary(map) {
    const parts = [map.title];
    for (const branch of map.branches) {
      parts.push(`${branch.label}: ${branch.children.join(", ")}`);
    }
    return parts.join(". ");
  }

  _setStatus(message) {
    this.statusElement.textContent = message || "";
  }

  _applyView() {
    if (!this.svg || !this.view) return;
    this.svg.setAttribute(
      "viewBox",
      `${this.view.x} ${this.view.y} ${this.view.w} ${this.view.h}`
    );
  }

  _updateControls() {
    if (!this.base || !this.view) return;
    const atFit = this.view.w >= this.base.w - 0.5;
    const atMaxZoom = this.view.w <= this.base.w / 4 + 0.5;
    this.zoomOutButton.disabled = atFit;
    this.zoomInButton.disabled = atMaxZoom;
    this.fitButton.disabled = atFit;
    this.viewport.classList.toggle("is-zoomed", !atFit);
  }

  zoomIn() {
    this._zoom(1.25);
  }

  zoomOut() {
    this._zoom(0.8);
  }

  resetView() {
    if (!this.base) return;
    this.view = { x: 0, y: 0, w: this.base.w, h: this.base.h };
    this._applyView();
    this._updateControls();
  }

  _zoom(factor) {
    if (!this.base || !this.view) return;
    const minWidth = this.base.w / 4;
    const maxWidth = this.base.w;
    const nextWidth = clamp(this.view.w / factor, minWidth, maxWidth);

    if (Math.abs(nextWidth - this.view.w) < 0.1) return;

    const ratio = nextWidth / this.view.w;
    const nextHeight = this.view.h * ratio;
    const centerX = this.view.x + this.view.w / 2;
    const centerY = this.view.y + this.view.h / 2;

    const x = clamp(centerX - nextWidth / 2, 0, this.base.w - nextWidth);
    const y = clamp(centerY - nextHeight / 2, 0, this.base.h - nextHeight);

    this.view = { x, y, w: nextWidth, h: nextHeight };
    this._applyView();
    this._updateControls();
    this._setStatus("Kéo sơ đồ để xem phần khác.");
  }

  _onPointerDown(event) {
    if (!this.map || !this.base || !this.view) return;
    if (this.view.w >= this.base.w - 0.5) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (this.drag) return;

    this.drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      view: { ...this.view },
    };
    this.viewport.classList.add("is-dragging");
    try {
      this.viewport.setPointerCapture(event.pointerId);
    } catch {
      // Một số trình duyệt cũ không hỗ trợ pointer capture; bỏ qua.
    }
    event.preventDefault();
  }

  _onPointerMove(event) {
    if (!this.drag || !this.base || !this.view) return;
    if (this.drag.pointerId !== event.pointerId) return;

    const rect = this.viewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const scale = Math.min(rect.width / this.view.w, rect.height / this.view.h);
    if (!scale) return;

    const dx = (event.clientX - this.drag.startX) / scale;
    const dy = (event.clientY - this.drag.startY) / scale;
    const x = clamp(this.drag.view.x - dx, 0, this.base.w - this.view.w);
    const y = clamp(this.drag.view.y - dy, 0, this.base.h - this.view.h);

    this.view = { ...this.view, x, y };
    this._applyView();
    event.preventDefault();
  }

  _onPointerUp(event) {
    if (!this.drag || this.drag.pointerId !== event.pointerId) return;
    this.drag = null;
    this.viewport.classList.remove("is-dragging");
    try {
      this.viewport.releasePointerCapture(event.pointerId);
    } catch {
      // Bỏ qua nếu trình duyệt đã tự nhả con trỏ.
    }
  }

  async download() {
    if (!this.svg || !this.base) return;
    const svg = this.svg.cloneNode(true);
    svg.setAttribute("xmlns", SVG_NS);
    svg.setAttribute("width", String(this.base.w));
    svg.setAttribute("height", String(this.base.h));
    svg.setAttribute("viewBox", `0 0 ${this.base.w} ${this.base.h}`);

    let svgUrl = "";
    let pngUrl = "";
    try {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }

      const serialized = new XMLSerializer().serializeToString(svg);
      const svgBlob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
      svgUrl = URL.createObjectURL(svgBlob);

      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = svgUrl;
      });

      const scale = 2;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(this.base.w * scale);
      canvas.height = Math.round(this.base.h * scale);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas-unavailable");

      context.fillStyle = "#FCFDFF";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      const pngBlob = await new Promise((resolve) => {
        canvas.toBlob(resolve, "image/png");
      });
      if (!pngBlob) throw new Error("blob-unavailable");

      pngUrl = URL.createObjectURL(pngBlob);
      const link = document.createElement("a");
      link.href = pngUrl;
      link.download = "ban-dong-hanh-mindmap.png";
      document.body.appendChild(link);
      link.click();
      link.remove();
      this._setStatus("Đã tải ảnh sơ đồ.");
    } catch {
      this._setStatus("Mình chưa tải được ảnh. Bạn thử lại nhé.");
    } finally {
      if (svgUrl) URL.revokeObjectURL(svgUrl);
      if (pngUrl) window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
    }
  }
}
