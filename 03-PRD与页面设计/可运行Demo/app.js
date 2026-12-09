"use strict";

const app = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const toolsPanel = document.querySelector("#demo-tools");
const toolsHome = document.querySelector("#tools-home");
const toastNode = document.querySelector("#toast");
const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const attr = (name, value) => value ? ' ' + name + '="' + esc(value) + '"' : "";
const button = (label, action, css = "btn", data = "", disabled = false) =>
  `<button type="button" class="${css}" data-action="${action}" ${data}${disabled ? " disabled" : ""}>${esc(label)}</button>`;
const badge = state => `<span class="status ${state}">${STATUS[state]}</span>`;
const zone = '<small>北京时间（UTC+8）</small>';
const idAttr = id => attr("data-id", id);
const pageSize = 10;
const emptyForm = () => ({ name: "", start: "", end: "", items: [], conditions: [] });
const emptyCondition = () => ({ from: "", to: "", items: [], rule: "" });
const overlapNotice = '<small>全部条件须通过</small>';
const state = {
  now: DEFAULT_NOW, kind: "default", records: seed("default"), faults: new Set(),
  nextId: 5, page: "list", id: "", origin: "list", filters: {}, draftFilters: {},
  listPage: 1, listPhase: "loading", listRun: 0, expanded: new Set(),
  draft: null, baseline: "", errors: {}, warning: "", blocked: false,
  viewError: false, pendingPublish: null, modal: "", busy: false, opener: null
};

let toastTimer;
let searchTimer;
let picker = null;
let endRequest = null;
let leaving = null;

function record(id = state.id) {
  return state.records.find(activity => activity.id === id);
}

function consume(fault) {
  return state.faults.delete(fault);
}

function notify(message) {
  clearTimeout(toastTimer);
  toastNode.innerHTML = `<div class="toast-item">${esc(message)}</div>`;
  toastTimer = setTimeout(() => { toastNode.textContent = ""; }, 3200);
}

function error(key, tab = '') {
  const message = state.errors[key];
  return message ? `<div class="error" id="error-${key}"${tab}>${esc(message)}</div>` : "";
}

function invalid(key) {
  return state.errors[key] ? ` aria-invalid="true" aria-describedby="error-${key}"` : "";
}

function field(label, key, value, options = {}) {
  const { type = "text", required = false, placeholder = "", inputmode = "", data = "", errorKey = key } = options;
  return `<div class="field"><label for="${key}">${label}${required ? '<span class="required" aria-hidden="true">*</span>' : ""}</label>
    <input id="${key}" name="${key}" type="${type}" value="${esc(value)}"${type === "datetime-local" ? ' step="1"' : ""}${required ? ' aria-required="true"' : ""}${attr("placeholder", placeholder)}${attr("inputmode", inputmode)}${invalid(errorKey)} ${data}>
    ${error(errorKey)}</div>`;
}

function productTable(items, compact = false) {
  return `<table><thead><tr>${compact ? "" : '<th scope="col">商品编号</th>'}
    <th scope="col">${compact ? "促销商品" : "商品名称"}</th><th scope="col" class="number">原价（元）</th>
    <th scope="col" class="number">活动价（元）</th><th scope="col" class="number">每人限购（件）</th></tr></thead>
    <tbody>${items.map(item => `<tr>${compact ? "" : `<td class="mono">${esc(item.id)}</td>`}
      <td>${esc(item.name)}</td>
      <td class="number">${money(item.original)}</td><td class="number price">${money(item.price)}</td>
      <td class="number">${esc(item.limit)}</td></tr>`).join("")}</tbody></table>`;
}

function conditionSummary(activity, showFields = false) {
  return activity.conditions.map((condition, i) => `<article class="condition">
    <h3>条件 ${i + 1} <small>· ${condition.rule === "exclude" ? "不能参加" : "才可参加"}</small></h3>
    ${showFields ? `<dl class="condition-facts">
      <div><dt>付款时间从（含）</dt><dd>${displayTime(condition.from)}</dd></div>
      <div><dt>到（不含）</dt><dd>${displayTime(condition.to)}</dd></div>
      <div><dt>要检查的商品</dt><dd>${condition.items.map(id => esc(products[id].name)).join("、")}</dd></div>
    </dl>` : ""}
    <p class="preview">${esc(preview(condition))}</p></article>`).join("");
}

function timeRange(label, fieldName) {
  const from = fieldName + "From";
  const to = fieldName + "To";
  const item = (key, endpoint) =>
    `<input type="datetime-local" step="1" name="${key}" aria-label="${label}${endpoint}" value="${esc(state.draftFilters[key])}"${invalid(fieldName + "Range")}>`;
  return `<div class="field span-3" role="group" aria-label="${label}"><div class="field-label">${label}</div>
    <div class="range">${item(from, "从")}<span class="muted">至</span>${item(to, "到")}</div>${error(fieldName + "Range")}</div>`;
}

function filterForm() {
  const values = state.draftFilters;
  return `<form class="card filters" id="filters" novalidate>
    <div class="section-head"><h2>活动筛选</h2>${zone}</div>
    <div class="filter-grid">
      <div class="span-2">${field("活动编号", "filter-id", values.id, { placeholder: "输入编号片段，如 001", data: 'data-filter="id"' })}</div>
      <div class="span-2">${field("活动名称", "filter-name", values.name, { placeholder: "输入名称片段，如“咖啡”", data: 'data-filter="name"' })}</div>
      <div class="field span-2"><label for="filter-status">活动状态</label><select id="filter-status" name="status" data-filter="status">
        <option value="">全部</option>${Object.entries(STATUS).map(([id, text]) => `<option value="${id}"${id === values.status ? " selected" : ""}>${text}</option>`).join("")}
      </select></div>
      ${timeRange("活动开始时间", "start")}${timeRange("计划结束时间", "end")}
      <div class="span-2">${field("促销商品编号", "filter-productId", values.productId, { placeholder: "如 M 或 SB-1001", data: 'data-filter="productId"' })}</div>
      <div class="span-2">${field("促销商品名称", "filter-productName", values.productName, { placeholder: "输入商品关键词", data: 'data-filter="productName"' })}</div>
      <div class="actions filter-actions span-2">${button("重置", "reset-filters")}<button type="submit" class="btn primary">查询</button></div>
    </div></form>`;
}

function listRow(activity) {
  const { id } = activity;
  const status = statusAt(activity, state.now);
  return `<tbody><tr class="activity-row">
    <td class="mono">${esc(id)}</td><td>${esc(activity.name)}</td><td>${badge(status)}</td>
    <td><time>${displayTime(activity.start)}</time></td><td><time>${displayTime(activity.end)}</time></td>
    <td><div class="actions row-actions">${button("详情", "detail", "link", idAttr(id))}
      ${status === "pending" ? button("编辑", "edit", "link", idAttr(id)) : ""}
      ${status !== "ended" ? `<details class="more"><summary class="link">更多</summary>${button("提前结束", "end", "link destructive", idAttr(id))}</details>` : ""}
    </div></td></tr><tr class="activity-body"><td colspan="6">
    <div class="inline-products">${productTable(activity.items, true)}</div>
    <details class="condition-toggle" data-activity="${esc(id)}"${state.expanded.has(id) ? " open" : ""}>
    <summary>${state.expanded.has(id) ? "收起" : "展开"}参与条件</summary>
    <div class="muted small">${overlapNotice}</div>${conditionSummary(activity)}</details></td></tr></tbody>`;
}

function renderListBody() {
  const container = $("#list-results");
  if (!container) return;
  container.setAttribute("aria-busy", state.listPhase === "loading" ? "true" : "false");
  if (state.listPhase === "loading") {
    container.innerHTML = '<div aria-label="正在加载活动"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div>';
    return;
  }
  if (state.listPhase === "failure") {
    container.innerHTML = `<div class="empty" role="alert"><p>活动列表加载失败</p>${button("重试", "retry-list")}</div>`;
    return;
  }
  const found = state.records.filter(activity => matches(activity, state.filters, state.now));
  const pages = Math.max(1, Math.ceil(found.length / pageSize));
  state.listPage = Math.min(state.listPage, pages);
  if (!found.length) {
    const empty = !state.records.length;
    container.innerHTML = `<div class="empty"><p>${empty ? "暂无活动" : "没有符合条件的活动"}</p>
      ${empty ? button("新增活动", "new", "btn primary") : button("重置筛选", "reset-filters")}</div><div class="pagination muted">共 0 条活动</div>`;
    return;
  }
  const start = (state.listPage - 1) * pageSize;
  container.innerHTML = `<div class="table-scroll"><table class="list-table" aria-label="活动列表">
    <colgroup><col style="width:11%"><col style="width:21%"><col style="width:11%"><col style="width:17%"><col style="width:17%"><col style="width:23%"></colgroup>
    <thead><tr><th scope="col">活动编号</th><th scope="col">活动名称</th><th scope="col">状态</th>
    <th scope="col">活动开始时间</th><th scope="col">计划结束时间</th><th scope="col">操作</th></tr></thead>
    ${found.slice(start, start + pageSize).map(listRow).join("")}</table></div>
    <div class="pagination"><span class="muted">共 <strong>${found.length}</strong> 条活动</span><div class="actions">
    ${button("上一页", "prev", "btn compact", "", state.listPage === 1)}
    <span class="page-number" aria-label="第 ${state.listPage} 页，共 ${pages} 页">${state.listPage}</span>
    ${button("下一页", "next", "btn compact", "", state.listPage >= pages)}</div></div>`;
}

function loadList() {
  const run = ++state.listRun;
  state.listPhase = "loading";
  renderListBody();
  const failure = consume("list");
  setTimeout(() => {
    if (run !== state.listRun) return;
    state.listPhase = failure ? "failure" : "ready";
    renderListBody();
  }, 170);
}

function submitFilters(reset = false) {
  if (reset) state.draftFilters = {};
  const filters = Object.fromEntries(Object.entries(state.draftFilters).map(([key, value]) => [key, value.trim()]));
  state.errors = {};
  for (const fieldName of ["start", "end"]) {
    const from = fieldName + "From";
    const to = fieldName + "To";
    for (const key of [from, to]) filters[key] = normalizeTime(filters[key]);
    if ((state.draftFilters[from] && !filters[from]) || (state.draftFilters[to] && !filters[to])) {
      state.errors[fieldName + "Range"] = "请输入有效的北京时间";
    } else if (filters[from] && filters[to] && filters[from] > filters[to]) {
      state.errors[fieldName + "Range"] = "筛选起点须早于或等于终点";
    }
  }
  if (!Object.keys(state.errors).length) {
    state.filters = filters;
    state.listPage = 1;
    state.expanded.clear();
    loadList();
  }
  render();
  $("[aria-invalid=true]", app)?.focus();
}

function title(name, extras = "", actions = "") {
  return `<header class="page-head"><div class="title-line"><h1 tabindex="-1">${name}</h1>${extras}</div>${actions}</header>`;
}

function back(label = "返回列表") {
  return '<div class="back">' + button("← " + label, "back", "link") + "</div>";
}

function render() {
  app.className = state.page === "list" ? "" : "narrow";
  if (state.page === "list") {
    app.innerHTML = title("特价促销活动", "", button("＋ 新增活动", "new", "btn primary"))
      + filterForm() + '<section id="list-results" class="list-panel" aria-label="查询结果"></section>';
    renderListBody();
  } else if (state.viewError) {
    const message = state.page === "edit" ? "活动加载失败" : "活动详情加载失败";
    app.innerHTML = back() + title(state.page === "edit" ? "编辑特价促销活动" : "活动详情")
      + `<section class="card empty" role="alert"><p>${message}</p>${button("重试", "retry-view")}</section>`;
  } else if (state.page === "detail") {
    renderDetail();
  } else {
    renderForm();
  }
}

function navigate(page, id = "", origin = "list", notifyFocus = true) {
  state.page = page;
  state.id = id;
  state.origin = origin;
  state.viewError = false;
  state.errors = {};
  state.warning = "";
  state.blocked = false;
  state.pendingPublish = null;
  if (page === "edit" || page === "detail") {
    const activity = record();
    if (!activity) {
      navigate("list", "", "list", notifyFocus);
      notify("未找到该活动");
      return;
    }
    if (page === "edit" && statusAt(activity, state.now) !== "pending") {
      navigate("detail", id, "list", notifyFocus);
      return;
    }
    state.viewError = consume(page);
  }
  if (page === "list") {
    state.draftFilters = { ...state.filters };
    loadList();
  }
  if (page === "new" || page === "edit") {
    state.draft = page === "new" ? emptyForm() : copy(record());
    state.baseline = JSON.stringify(state.draft);
    if (page === "new" && suspendedPublish) {
      state.pendingPublish = suspendedPublish;
      state.draft = copy(suspendedPublish.config);
      suspendedPublish = null;
    }
  }
  const route = page === "list" ? "" : "#" + page + (id ? "/" + id : "");
  if (location.hash !== route) history.replaceState(null, "", location.href.split("#")[0] + route);
  render();
  renderTools();
  window.scrollTo(0, 0);
  if (notifyFocus) $("h1", app)?.focus({ preventScroll: true });
}

function mountRoute(hash = location.hash) {
  const [page, id] = hash.slice(1).split("/");
  if (page === "new" || ((page === "edit" || page === "detail") && id)) {
    navigate(page, id, "list", false);
  } else {
    navigate("list", "", "list", false);
  }
}

function renderDetail() {
  const activity = record();
  const status = statusAt(activity, state.now);
  const actions = `<div class="actions">${status === "pending" ? button("编辑", "edit", "btn", idAttr(activity.id)) : ""}
    ${status !== "ended" ? button("提前结束", "end", "btn", idAttr(activity.id)) : ""}</div>`;
  const fact = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const time = value => `<time>${displayTime(value)}</time>`;
  app.innerHTML = back() + title("活动详情", `<span class="mono muted">${esc(activity.id)}</span>${badge(status)}`, actions) + `
    <div class="detail-wrap"><section class="card"><header class="section-head"><h2>基本信息</h2>${zone}</header>
    <dl class="facts">${fact("活动名称", esc(activity.name))}${fact("发布时间", time(activity.published))}
    ${fact("活动开始", time(activity.start))}${fact("计划结束", time(activity.end))}
    ${fact("提前结束", time(activity.early))}${fact("实际结束", time(status === "ended" ? activity.early || activity.end : ""))}</dl></section>
    <section class="card"><header class="section-head"><h2>促销商品（${activity.items.length}）</h2></header>
    <div class="table-scroll">${productTable(activity.items)}</div></section>
    <section class="card"><header class="section-head"><h2>参与条件（${activity.conditions.length}）</h2>${overlapNotice}</header>
    ${conditionSummary(activity, true)}</section></div>`;
}

function productEditor() {
  const { items } = state.draft;
  if (!items.length) return '<div class="empty">尚未添加促销商品</div>';
  return `<div class="table-scroll"><table class="edit-table" aria-label="促销商品配置"><thead><tr>
    <th scope="col">商品编号</th><th scope="col">商品名称</th><th scope="col" class="number">原价（元）</th>
    <th scope="col">活动价（元）<span class="required">*</span></th>
    <th scope="col">每人限购（件）<span class="required">*</span></th><th scope="col">操作</th>
    </tr></thead><tbody>${items.map((item, i) => {
      const productInput = (key, label, placeholder, mode) => `<div class="field">
        <input id="${key}-${i}" data-item="${i}" data-key="${key}" aria-label="${esc(item.name)} ${label}" aria-required="true"
          inputmode="${mode}" value="${esc(item[key])}" placeholder="${placeholder}"${invalid(key + "-" + i)}>
        ${error(key + "-" + i)}</div>`;
      return `<tr><td class="mono">${esc(item.id)}</td><td>${esc(item.name)}${error("duplicate-" + i, ' tabindex="-1"')}</td>
        <td class="number">${money(item.original)}</td>
        <td>${productInput("price", "活动价（元）", "0.00", "decimal")}</td>
        <td>${productInput("limit", "每人限购（件）", "填写件数", "numeric")}</td>
        <td>${button("移除", "remove-item", "link destructive", attr("data-index", String(i)))}</td></tr>`;
    }).join("")}</tbody></table></div>`;
}

function conditionEditor(condition, i) {
  const dataIndex = attr("data-index", String(i));
  const time = (label, key) => field(label, key + "-" + i, condition[key], {
    type: "datetime-local", required: true, data: `data-condition="${i}" data-key="${key}"`
  });
  return `<article class="condition">
    <div class="section-head"><h3>条件 ${i + 1}</h3>${button("移除条件", "remove-condition", "link destructive", dataIndex)}</div>
    <div class="grid-two">
      ${time("付款时间从（含）", "from")}${time("到（不含）", "to")}
      <div class="field wide"><label for="check-${i}">要检查的商品<span class="required" aria-hidden="true">*</span></label>
        <div class="condition-search"><input id="check-${i}" data-condition-search="${i}" aria-controls="options-${i}" aria-required="true" autocomplete="off" placeholder="搜索商品名称"${invalid("check-" + i)}>
        <div class="options" id="options-${i}" hidden></div></div>
        <div class="chips">${condition.items.map(id => `<span class="chip">${esc(products[id].name)}
          <button type="button" data-action="remove-check" ${dataIndex}${idAttr(id)} aria-label="移除 ${esc(products[id].name)}">×</button></span>`).join("")}</div>
        ${error("check-" + i)}</div>
      <fieldset class="wide"><legend class="field-label">参加规则<span class="required" aria-hidden="true">*</span></legend>
        ${[["exclude", "不能参加"], ["include", "才可参加"]].map(([key, label]) => `<label>
          <input type="radio" name="rule-${i}" data-condition="${i}" data-key="rule" value="${key}"${condition.rule === key ? " checked" : ""}${invalid("rule-" + i)}> ${label}</label>`).join("")}
        ${error("rule-" + i)}</fieldset>
    </div><p class="preview" id="preview-${i}">${esc(preview(condition))}</p>
  </article>`;
}

function renderForm() {
  const editing = state.page === "edit";
  const activity = state.draft;
  const status = editing ? statusAt(record(), state.now) : "";
  const header = editing ? `<span class="mono muted">${esc(activity.id)}</span><span id="draft-status">${badge(status)}</span>` : "";
  const inputData = key => ({ required: true, data: `data-value="${key}"` });
  const pendingNote = state.pendingPublish ? `<div class="notice">发布结果暂未返回。${button("重试本次发布", "reopen-publish", "btn primary")}</div>` : "";
  const warning = state.warning ? `<div class="notice error" role="alert">${esc(state.warning)}${state.blocked ? button("查看详情", "view-blocked") : ""}</div>` : "";
  app.innerHTML = back(editing && state.origin === "detail" ? "返回详情" : "返回列表")
    + title(editing ? "编辑特价促销活动" : "新增特价促销活动", header) + pendingNote + warning
    + `<form class="form-wrap" id="activity-form" novalidate>
      <fieldset${state.pendingPublish ? " disabled" : ""}>
      <section class="card"><div class="section-head"><h2>基本信息</h2>${zone}</div>
      <div class="grid-two"><div class="wide">${field("活动名称", "name", activity.name, { ...inputData("name"), placeholder: "请输入活动名称" })}</div>
        ${field("活动开始时间", "start", activity.start, { ...inputData("start"), type: "datetime-local" })}
        ${field("计划结束时间", "end", activity.end, { ...inputData("end"), type: "datetime-local" })}</div></section>
      <section class="card"><div class="section-head"><h2>促销商品</h2>${button("添加商品", "open-picker")}</div>
        ${error("items", ' tabindex="-1"')}${productEditor()}</section>
      <section class="card"><div class="section-head"><h2>参与条件</h2><div class="actions">${overlapNotice}${button("添加条件", "add-condition")}</div></div>
        ${error("conditions", ' tabindex="-1"')}${activity.conditions.length ? activity.conditions.map(conditionEditor).join("") : '<div class="empty">尚未添加参与条件</div>'}</section>
      </fieldset><footer class="form-footer actions">
        ${button("取消", "back")}
        <button type="submit" class="btn primary"${state.blocked || state.pendingPublish || state.busy ? " disabled" : ""}>${state.busy ? "保存中…" : editing ? "保存修改" : "提交发布"}</button>
      </footer>
    </form>`;
}

function showOptions(input) {
  const search = input.value.trim().toLowerCase();
  const i = Number(input.dataset.conditionSearch);
  const options = $("#options-" + i);
  const available = catalog.filter(item => item.name.toLowerCase().includes(search) && !state.draft.conditions[i].items.includes(item.id));
  options.innerHTML = available.length ? available.map(item =>
    button(item.name + "（" + item.id + "）", "add-check", "link", attr("data-index", String(i)) + idAttr(item.id))
  ).join("") : '<span class="muted small">没有可选商品</span>';
  options.hidden = false;
}

function showErrors(errors) {
  state.errors = errors;
  render();
  const first = $("[aria-invalid=true], .error[tabindex]", app);
  first?.focus({ preventScroll: true });
  first?.scrollIntoView({ block: "center" });
}

function validateDraft(activity = state.draft) {
  const errors = validate(activity, state.now, state.page === "edit");
  return Object.keys(errors).length ? errors : null;
}

function submittedActivity(activity) {
  return { ...copy(activity), name: activity.name.trim(),
    items: activity.items.map(item => ({ ...item, price: money(item.price), limit: String(Number(item.limit)) })) };
}

function requestLeave(destination, trigger) {
  if (state.busy) return;
  const inForm = (state.page === "edit" || state.page === "new") && !state.viewError;
  if (inForm && (JSON.stringify(state.draft) !== state.baseline || state.pendingPublish)) {
    leaving = destination;
    const message = state.pendingPublish
      ? "当前发布结果仍待确认。可继续编辑并重试本次发布，或返回查看活动列表。"
      : "当前修改尚未保存。离开将丢弃本次修改。";
    openDialog("leave", "离开活动表单", `<p>${message}</p>`,
      button("继续编辑", "close-dialog") + button("放弃修改", "discard", "btn danger"), trigger, "close-dialog");
  } else destination();
}

function saveEdit() {
  if (state.busy || state.blocked) return;
  state.warning = "";
  state.busy = true;
  const submitted = copy(state.draft);
  const saveButton = $("#activity-form button[type=submit]");
  saveButton.textContent = "保存中…";
  saveButton.disabled = true;
  $(".form-footer [data-action=back]").disabled = true;
  $("fieldset", $("#activity-form")).disabled = true;
  setTimeout(() => {
    state.busy = false;
    const actual = statusAt(record(), state.now);
    if (actual !== "pending") {
      state.blocked = true;
      state.warning = actual === "active" ? "活动已开始，无法保存" : "活动已结束，无法保存";
      render();
      $("[data-action=view-blocked]", app)?.focus();
      return;
    }
    const errors = remoteErrors(submitted);
    if (errors) {
      showErrors(errors);
      return;
    }
    if (consume("save")) {
      state.warning = "保存失败，请重试";
      render();
      $("#activity-form button[type=submit]")?.focus();
      return;
    }
    const current = record();
    const updated = submittedActivity(submitted);
    Object.assign(current, updated);
    navigate("detail", current.id);
    notify(statusAt(updated, state.now) === "active" ? "修改已保存，活动已生效" : "修改已保存");
  }, 260);
}

function remoteErrors(activity) {
  const test = copy(activity);
  if (consume("duplicate")) {
    const target = test.items.find(item => item.id === "N") || test.items[0];
    if (target) {
      const index = test.items.indexOf(target);
      test.items.splice(index + 1, 0, copy(target));
      const errors = validateDraft(test) || {};
      const duplicate = errors["duplicate-" + (index + 1)];
      delete errors["duplicate-" + (index + 1)];
      errors["duplicate-" + index] = duplicate;
      return errors;
    }
  }
  if (consume("price")) {
    const target = test.items.find(item => item.id === "N") || test.items[0];
    if (target) target.price = String(target.original);
  }
  return validateDraft(test);
}

function renderTools() {
  const isForm = state.page === "new" || state.page === "edit";
  const canFill = state.page === "new" && !state.pendingPublish && !state.modal;
  const competeId = state.modal === "end" ? endRequest?.id : state.page === "edit" ? state.id : "";
  const canCompete = competeId && statusAt(record(competeId), state.now) !== "ended";
  const faults = [
    ["list", "活动列表加载失败"], ["detail", "活动详情加载失败"], ["edit", "编辑页加载失败"],
    ["picker", "商品查询失败"], ["race", "商品搜索首个响应延迟"], ["duplicate", "服务端拦截重复商品"],
    ["price", "服务端拒绝活动价"], ["save", "保存请求失败"], ["publish-lost", "发布成功后响应丢失"],
    ["publish-absent", "发布超时且未创建"], ["end-lost", "提前结束成功后响应丢失"]
  ];
  toolsPanel.innerHTML = `<div class="tools-bar">
    <small class="tools-clock"><time>${displayTime(state.now)}</time> · UTC+8</small>
    ${button("演示设置", "toggle-tools", "btn tool-toggle", 'aria-expanded="false" aria-controls="settings"')}
    <div class="settings" id="settings" hidden>
      <div class="field"><label for="scenario-clock">演示时钟 · 北京时间（UTC+8）</label>
      <input id="scenario-clock" type="datetime-local" step="1" value="${esc(state.now)}"></div>
      <div class="actions">${button("应用时间", "set-clock", "btn compact")}${button("回到默认时间", "reset-clock", "btn compact")}</div>
      <div class="field"><label for="scenario-fault">下一次操作故障</label><select id="scenario-fault">
      <option value="">选择一次性故障</option>${faults.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select>
      <small id="fault-summary">${state.faults.size ? "已设置 " + state.faults.size + " 项故障" : "启用后，匹配的操作将触发一次故障。"}</small></div>
      <div class="actions">${button("启用故障", "arm-fault", "btn compact")}${button("清除故障", "clear-faults", "btn compact")}</div>
      ${canFill || canCompete ? `<div class="actions">
        ${canFill ? button("填入新增示例", "fill-example", "btn compact") : ""}
        ${canCompete ? button("模拟其他运营结束", "compete", "btn compact", idAttr(competeId)) : ""}</div>` : ""}
      ${state.modal || isForm ? "" : `<div class="field"><label for="scenario-data">重置演示数据</label><select id="scenario-data">
        <option value="default"${state.kind === "default" ? " selected" : ""}>默认数据 · 4 条</option>
        <option value="pages"${state.kind === "pages" ? " selected" : ""}>分页数据 · 15 条</option>
        <option value="empty"${state.kind === "empty" ? " selected" : ""}>空活动库</option></select></div>
        <div>${button("载入数据集", "load-scenario", "btn compact")}</div>`}
    </div></div>`;
}

function toggleTools(show) {
  const settings = $("#settings");
  settings.hidden = !show;
  $("[data-action=toggle-tools]").setAttribute("aria-expanded", String(show));
  if (show) $("#scenario-clock").focus();
}

function setClock(now) {
  if (!now) {
    $("#scenario-clock").reportValidity();
    $("#scenario-clock").focus();
    return;
  }
  state.now = now;
  renderTools();
  if (state.page === "list" && state.listPhase === "ready") renderListBody();
  if (state.page === "detail" && !state.viewError) renderDetail();
  if (state.page === "edit" && !state.viewError) $("#draft-status").innerHTML = badge(statusAt(record(), state.now));
  if (state.modal) $("[data-action=toggle-tools]", dialog)?.focus();
  notify("演示时间已更新");
}

function resetScenario() {
  if (state.modal || state.busy) return;
  state.kind = $("#scenario-data").value;
  state.records = seed(state.kind);
  state.now = DEFAULT_NOW;
  state.nextId = 5;
  state.faults.clear();
  state.filters = {};
  state.expanded.clear();
  state.listPage = 1;
  suspendedPublish = null;
  navigate("list");
  notify("已载入演示数据，时钟已重置");
}

function openDialog(kind, titleText, body, buttons, trigger = null, focusAction = "") {
  const isOpen = dialog.open;
  if (!isOpen) state.opener = trigger || document.activeElement;
  state.modal = kind;
  toolsHome.append(toolsPanel);
  dialog.className = kind === "picker" ? "picker" : "";
  dialog.innerHTML = `<div class="dialog-layout"><header class="dialog-head"><h2 id="dialog-title">${titleText}</h2>
    <div id="tools-slot"></div>${button("×", "close-dialog", "btn compact", 'aria-label="关闭弹窗"', state.busy)}</header>
    <div class="dialog-content">${body}</div><footer class="dialog-foot">${buttons}</footer></div>`;
  $("#tools-slot", dialog).append(toolsPanel);
  renderTools();
  if (!isOpen) dialog.showModal();
  if (focusAction) $(".dialog-foot [data-action=" + focusAction + "]", dialog)?.focus();
}

function closeDialog(restoreFocus = true) {
  if (state.busy || !dialog.open) return;
  toolsHome.append(toolsPanel);
  dialog.close();
  state.modal = "";
  if (restoreFocus) {
    if (state.opener?.isConnected) state.opener.focus();
    else $("h1", app)?.focus();
  }
  state.opener = null;
  renderTools();
}

function openPicker(trigger) {
  picker = { selected: new Set(), query: "", result: [], phase: "loading", token: 0 };
  openDialog("picker", "添加促销商品", `
    ${field("商品编号或名称", "picker-search", "", { type: "search", placeholder: "搜索编号或名称", data: 'autocomplete="off"' })}
    <div id="picker-results" aria-live="polite"></div><div id="picker-selection"></div>`,
    button("取消", "close-dialog") + button("添加所选", "picker-apply", "btn primary", "", true), trigger);
  $("#picker-search").focus();
  scheduleSearch("", 0);
  renderPickerSelection();
}

function scheduleSearch(query, debounce = 250) {
  clearTimeout(searchTimer);
  const current = picker;
  const token = ++current.token;
  current.query = query;
  current.phase = "loading";
  renderPickerResults();
  searchTimer = setTimeout(() => {
    const slow = query.trim() && consume("race");
    const failed = consume("picker");
    setTimeout(() => {
      if (state.modal !== "picker" || picker !== current || token !== current.token) return;
      const value = query.trim().toLowerCase();
      current.result = catalog.filter(item => item.id.toLowerCase().includes(value) || item.name.toLowerCase().includes(value));
      current.phase = failed ? "failure" : "ready";
      renderPickerResults();
    }, slow ? 950 : 130);
  }, debounce);
}

function renderPickerResults() {
  if (!picker || !$("#picker-results")) return;
  const target = $("#picker-results");
  target.setAttribute("aria-busy", String(picker.phase === "loading"));
  if (picker.phase === "loading") {
    target.innerHTML = '<div aria-label="正在搜索商品"><span class="skeleton"></span><span class="skeleton"></span></div>';
    return;
  }
  if (picker.phase === "failure") {
    target.innerHTML = `<div class="empty" role="alert"><p>商品加载失败</p>${button("重试", "retry-picker")}</div>`;
    return;
  }
  if (!picker.result.length) {
    target.innerHTML = '<div class="empty">未找到匹配商品，请尝试其他编号或名称</div>';
    return;
  }
  target.innerHTML = `<div class="table-scroll"><table class="picker-table" aria-label="商品搜索结果"><thead><tr>
    <th scope="col">操作</th><th scope="col">商品编号</th><th scope="col">商品名称</th><th scope="col" class="number">原价（元）</th>
    </tr></thead><tbody>${picker.result.map(item => {
      const added = state.draft.items.some(row => row.id === item.id);
      const caption = added ? "已添加" : picker.selected.has(item.id) ? "取消选择" : "选择";
      return `<tr><td>${button(caption, "picker-toggle", "btn compact", idAttr(item.id), added)}</td>
        <td class="mono">${item.id}</td><td>${item.name}</td><td class="number">${money(item.original)}</td></tr>`;
    }).join("")}</tbody></table></div>`;
}

function renderPickerSelection() {
  $("#picker-selection").innerHTML = `<div class="field"><div class="field-label">已选商品</div>
    <div class="chips">${[...picker.selected].map(id => `<span class="chip">${products[id].name}（${id}）
      <button type="button" data-action="picker-remove" ${idAttr(id)} aria-label="移除 ${id}">×</button></span>`).join("") || '<span class="muted small">尚未选择</span>'}</div></div>`;
  $("[data-action=picker-apply]", dialog).disabled = !picker.selected.size;
}

function showPublish(trigger) {
  const activity = state.pendingPublish?.config || state.draft;
  if (state.pendingPublish) {
    openDialog("publish", "发布结果暂未返回", '<p>请重试查询本次发布结果。若活动已发布，将打开该活动详情。</p>',
      button("返回表单", "return-publish") + button("重试本次发布", "confirm-publish", "btn primary"), trigger, "confirm-publish");
    return;
  }
  openDialog("publish", "发布活动", `<dl class="facts">
    <div><dt>活动名称</dt><dd>${esc(activity.name.trim())}</dd></div>
    <div><dt>计划时段</dt><dd>${displayTime(activity.start)} 至 ${displayTime(activity.end)}<br>${zone}</dd></div>
    <div><dt>本次发布</dt><dd>${activity.items.length} 件促销商品、${activity.conditions.length} 条参与条件</dd></div></dl>
    <p class="muted small">待开始时可编辑。计划时段内发布成功时立即生效。</p>`,
    button("取消", "close-dialog") + button("确认发布", "confirm-publish", "btn primary"), trigger, "close-dialog");
}

function setDialogBusy(action, label) {
  state.busy = true;
  all(".dialog-foot button, .dialog-head > button", dialog).forEach(node => { node.disabled = true; });
  $("[data-action=" + action + "]", dialog).textContent = label;
}

function publish() {
  if (state.busy) return;
  const request = state.pendingPublish || { config: copy(state.draft), outcome: "", id: "" };
  setDialogBusy("confirm-publish", "发布中…");
  setTimeout(() => {
    state.busy = false;
    if (request.outcome === "created") {
      finishPublish(request.id);
      return;
    }
    const errors = request.outcome === "absent"
      ? { ["price-" + Math.max(0, request.config.items.findIndex(item => item.id === "N"))]: "请核对活动价后重新发布" }
      : remoteErrors(request.config);
    if (errors) {
      state.pendingPublish = null;
      closeDialog(false);
      showErrors(errors);
      return;
    }
    if (consume("publish-absent")) {
      request.outcome = "absent";
      state.pendingPublish = request;
      showPublish();
      return;
    }
    let id;
    do {
      id = "ACT-" + String(state.nextId++).padStart(3, "0");
    } while (record(id));
    state.records.push({ ...submittedActivity(request.config), id, published: state.now });
    if (consume("publish-lost")) {
      request.outcome = "created";
      request.id = id;
      state.pendingPublish = request;
      showPublish();
    } else finishPublish(id);
  }, 300);
}

function finishPublish(id) {
  closeDialog(false);
  navigate("detail", id);
  notify("活动已发布");
}

function showEnd(id, trigger) {
  const activity = record(id);
  const status = statusAt(activity, state.now);
  if (status === "ended") {
    notify(activity.early ? "活动已提前结束" : "活动已到期");
    render();
    return;
  }
  endRequest = { id };
  openDialog("end", "提前结束活动", `<p><strong class="mono">${esc(id)}</strong> · ${esc(activity.name)}</p>
    <p>当前状态 ${badge(status)}</p><p>确认后活动立即结束。已创建的订单保留成交价。</p>
    ${status === "pending" ? "<p>活动到计划开始时也不会生效。</p>" : ""}`,
    button("取消", "close-dialog") + button("确认结束", "confirm-end", "btn danger"), trigger, "close-dialog");
}

function endActivity() {
  if (state.busy) return;
  setDialogBusy("confirm-end", "结束中…");
  setTimeout(() => {
    state.busy = false;
    const activity = record(endRequest.id);
    const status = statusAt(activity, state.now);
    let message = "活动已提前结束";
    if (status === "ended") {
      if (!activity.early) message = "活动已到期";
    } else {
      activity.early = state.now;
      if (consume("end-lost")) {
        openDialog("end", "结束结果暂未返回", "<p>请重试本次结束操作，确认活动的最新状态。</p>",
          button("关闭", "close-dialog") + button("重试结束", "confirm-end", "btn danger"), null, "confirm-end");
        return;
      }
    }
    closeDialog(false);
    if (state.page === "list") loadList();
    else render();
    $("h1", app)?.focus({ preventScroll: true });
    notify(message);
  }, 300);
}

let suspendedPublish = null;

function refreshFaultSummary() {
  $("#fault-summary").textContent = state.faults.size
    ? "已设置 " + state.faults.size + " 项故障"
    : "启用后，匹配的操作将触发一次故障。";
}

function returnFromForm() {
  if (state.pendingPublish) suspendedPublish = state.pendingPublish;
  if (state.page === "edit" && state.origin === "detail") navigate("detail", state.id);
  else navigate("list");
}

const actions = {
  new() { navigate("new"); },
  detail(target) { navigate("detail", target.dataset.id); },
  edit(target) { navigate("edit", target.dataset.id, state.page); },
  back(target) {
    requestLeave(state.page === "detail" ? () => navigate("list") : returnFromForm, target);
  },
  "reset-filters"() { submitFilters(true); },
  "retry-list"() { loadList(); },
  "retry-view"() { navigate(state.page, state.id, state.origin); },
  prev() { state.listPage--; loadList(); },
  next() { state.listPage++; loadList(); },
  "open-picker"(target) { openPicker(target); },
  "retry-picker"() { scheduleSearch(picker.query, 0); },
  "picker-toggle"(target) {
    const id = target.dataset.id;
    if (!picker.selected.delete(id)) picker.selected.add(id);
    renderPickerResults();
    renderPickerSelection();
    $("[data-action=picker-toggle][data-id=" + id + "]", dialog)?.focus();
  },
  "picker-remove"(target) {
    picker.selected.delete(target.dataset.id);
    renderPickerResults();
    renderPickerSelection();
    $("#picker-search").focus();
  },
  "picker-apply"() {
    if (!picker.selected.size) return;
    const firstAdded = state.draft.items.length;
    picker.selected.forEach(id => state.draft.items.push(productRow(id)));
    state.errors = {};
    closeDialog(false);
    render();
    $("#price-" + firstAdded)?.focus();
  },
  "remove-item"(target) {
    state.draft.items.splice(Number(target.dataset.index), 1);
    state.errors = {};
    render();
    $("[data-action=open-picker]", app)?.focus({ preventScroll: true });
  },
  "add-condition"() {
    state.draft.conditions.push(emptyCondition());
    delete state.errors.conditions;
    render();
    $("#from-" + (state.draft.conditions.length - 1))?.focus();
  },
  "remove-condition"(target) {
    const index = Number(target.dataset.index);
    state.draft.conditions.splice(index, 1);
    state.errors = {};
    render();
    ($("#from-" + Math.min(index, state.draft.conditions.length - 1)) || $("[data-action=add-condition]", app))?.focus();
  },
  "add-check"(target) {
    const { id, index } = target.dataset;
    state.draft.conditions[index].items.push(id);
    delete state.errors["check-" + index];
    render();
    $("#check-" + index)?.focus();
  },
  "remove-check"(target) {
    const { id, index } = target.dataset;
    const { items } = state.draft.conditions[index];
    items.splice(items.indexOf(id), 1);
    render();
    $("#check-" + index)?.focus();
  },
  "close-dialog"() {
    if (state.modal === "publish" && state.pendingPublish) {
      actions["return-publish"]();
      return;
    }
    const refreshEnd = state.modal === "end" && record(endRequest.id)?.early;
    closeDialog(!refreshEnd);
    if (refreshEnd) {
      render();
      $("h1", app)?.focus({ preventScroll: true });
    }
  },
  "confirm-publish"() { publish(); },
  "return-publish"() {
    closeDialog(false);
    render();
    $("[data-action=reopen-publish]", app)?.focus();
  },
  "reopen-publish"(target) { showPublish(target); },
  end(target) { showEnd(target.dataset.id, target); },
  "confirm-end"() { endActivity(); },
  "view-blocked"(target) { requestLeave(() => navigate("detail", state.id), target); },
  discard() { closeDialog(false); leaving(); },
  "toggle-tools"() { toggleTools($("#settings").hidden); },
  "set-clock"() { setClock(normalizeTime($("#scenario-clock").value)); },
  "reset-clock"() { setClock(DEFAULT_NOW); },
  "arm-fault"() {
    const select = $("#scenario-fault");
    if (!select.value) { select.focus(); return; }
    if (select.value === "publish-lost") state.faults.delete("publish-absent");
    if (select.value === "publish-absent") state.faults.delete("publish-lost");
    state.faults.add(select.value);
    refreshFaultSummary();
    notify("已启用：" + select.selectedOptions[0].textContent);
    toggleTools(false);
    $("[data-action=toggle-tools]").focus();
  },
  "clear-faults"() { state.faults.clear(); refreshFaultSummary(); },
  "load-scenario"() { resetScenario(); },
  "fill-example"() {
    state.draft = copy(augustExample);
    state.errors = {};
    toggleTools(false);
    render();
    $("#name").focus();
  },
  compete(target) {
    const activity = record(target.dataset.id);
    if (statusAt(activity, state.now) !== "ended") activity.early = state.now;
    setClock(state.now);
    notify("已模拟其他运营提前结束活动");
  }
};

document.addEventListener("click", event => {
  const trigger = event.target.closest("[data-action]");
  if (!toolsPanel.contains(event.target) && !$("#settings").hidden) toggleTools(false);
  if (!event.target.closest(".condition")) all(".options", app).forEach(node => { node.hidden = true; });
  if (trigger && !trigger.disabled) actions[trigger.dataset.action]?.(trigger);
});

function validProductInput(key, value) {
  if (key === "price") return value === "" || /^\d+(?:\.\d{0,2})?$/.test(value);
  return /^\d*$/.test(value);
}

function checkProductInsertion(event) {
  const input = event.target;
  if (input.dataset?.item === undefined || event.isComposing) return;
  if (event.type === "beforeinput" && event.inputType !== "insertText") return;
  const text = event.clipboardData?.getData("text/plain") ?? event.data;
  if (typeof text !== "string") return;
  const next = input.value.slice(0, input.selectionStart) + text + input.value.slice(input.selectionEnd);
  if (!validProductInput(input.dataset.key, next)) event.preventDefault();
}

function updateProductInput(input) {
  const { item, key } = input.dataset;
  const product = state.draft.items[item];
  if (validProductInput(key, input.value)) product[key] = input.value;
  else input.value = product[key];
}

document.addEventListener("beforeinput", checkProductInsertion);
document.addEventListener("paste", checkProductInsertion);
document.addEventListener("compositionend", event => {
  if (event.target.dataset.item !== undefined) updateProductInput(event.target);
});

document.addEventListener("input", event => {
  const input = event.target;
  const data = input.dataset;
  const value = input.type === "datetime-local" ? normalizeTime(input.value) : input.value;
  if (input.form?.id === "filters") state.draftFilters[data.filter || input.name] = input.value;
  else if (input.id === "picker-search") scheduleSearch(input.value);
  else if (data.conditionSearch !== undefined) showOptions(input);
  else if (data.value) {
    state.draft[data.value] = value;
  } else if (data.item !== undefined) {
    if (!event.isComposing) updateProductInput(input);
  } else if (data.condition !== undefined) {
    const condition = state.draft.conditions[data.condition];
    condition[data.key] = value;
    $("#preview-" + data.condition).textContent = preview(condition);
  }
});

document.addEventListener("focusin", event => {
  const input = event.target;
  all(".options", app).forEach(node => {
    if (!node.parentElement.contains(input)) node.hidden = true;
  });
  if (input.dataset.conditionSearch !== undefined && input.value.trim()) showOptions(input);
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !$("#settings").hidden) {
    event.preventDefault();
    toggleTools(false);
    $("[data-action=toggle-tools]").focus();
  }
  if (event.target.dataset.conditionSearch !== undefined) {
    if (event.key === "Enter") event.preventDefault();
    if (event.key === "Escape") $("#options-" + event.target.dataset.conditionSearch).hidden = true;
  }
});

document.addEventListener("submit", event => {
  event.preventDefault();
  if (event.target.id === "filters") { submitFilters(); return; }
  if (event.target.id !== "activity-form" || state.busy || state.blocked || state.pendingPublish) return;
  if (state.page === "edit" && statusAt(record(), state.now) !== "pending") {
    saveEdit();
    return;
  }
  const errors = validateDraft();
  if (errors) showErrors(errors);
  else if (state.page === "edit") saveEdit();
  else {
    state.errors = {};
    showPublish(event.submitter);
  }
});

app.addEventListener("toggle", event => {
  const node = event.target;
  if (!node.matches(".condition-toggle")) return;
  if (node.open) state.expanded.add(node.dataset.activity);
  else state.expanded.delete(node.dataset.activity);
  $("summary", node).textContent = (node.open ? "收起" : "展开") + "参与条件";
}, true);

dialog.addEventListener("cancel", event => {
  event.preventDefault();
  if (!state.busy) actions["close-dialog"]();
});

window.addEventListener("hashchange", () => {
  const requested = location.hash;
  const current = state.page === "list" ? "" : "#" + state.page + (state.id ? "/" + state.id : "");
  history.replaceState(null, "", location.href.split("#")[0] + current);
  if (state.busy || requested === current) return;
  if (dialog.open) actions["close-dialog"]();
  requestLeave(() => {
    if (state.pendingPublish) suspendedPublish = state.pendingPublish;
    mountRoute(requested);
  });
});

mountRoute();
