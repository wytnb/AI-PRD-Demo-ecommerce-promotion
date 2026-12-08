"use strict";

const DEFAULT_NOW = "2026-07-31T12:00:00";
const STATUS = { pending: "待开始", active: "进行中", ended: "已结束" };
const catalog = [
  ["M", "商品 M", 12], ["N", "商品 N", 20], ["P", "商品 P", 8],
  ["SB-1001", "浓缩咖啡", 18], ["SB-1002", "浓缩咖啡", 24],
  ["X", "商品 X", 9], ["Y", "商品 Y", 11], ["Z", "商品 Z", 13],
  ["A", "商品 A", 6], ["B", "商品 B", 7], ["C", "商品 C", 8]
].map(([id, name, original]) => ({ id, name, original }));
const products = Object.fromEntries(catalog.map(product => [product.id, product]));
const date = (monthDay, time = "00:00:00") => "2026-" + monthDay + "T" + time;
const copy = value => JSON.parse(JSON.stringify(value));
const displayTime = value => value ? value.replace("T", " ") : "—";
const money = value => Number(value).toFixed(2);
const productRow = (id, price = "", limit = "") => ({ ...products[id], price, limit });
const conditionA = { from: date("06-01"), to: date("08-01"), items: ["X", "Y", "Z"], rule: "exclude" };
const conditionB = { from: date("08-01"), to: date("09-01"), items: ["A", "B", "C"], rule: "exclude" };
const conditionC = { from: date("07-01"), to: date("08-01"), items: ["X", "Y"], rule: "include" };
const augustExample = {
  name: "8 月双品特价", start: date("08-01"), end: date("09-01"),
  items: [productRow("M", "10.00", "5"), productRow("N", "16.00", "2")],
  conditions: [conditionA, conditionB]
};

function seed(kind) {
  if (kind === "empty") return [];
  const activities = [
    { ...augustExample, id: "ACT-001", name: "8 月商品特价", published: date("07-31", "10:00:00") },
    { id: "ACT-002", name: "7 月商品特价", published: date("07-01", "09:00:00"),
      start: date("07-01", "10:00:00"), end: date("07-25"), items: [productRow("P", "6.00", "3")], conditions: [conditionA] },
    { id: "ACT-003", name: "会员咖啡特价", published: date("07-26", "09:00:00"),
      start: date("07-30", "09:00:00"), end: date("08-05"), items: [productRow("SB-1001", "15.00", "3")], conditions: [conditionC] },
    { id: "ACT-004", name: "周末咖啡优惠", published: date("07-29", "09:00:00"),
      start: date("08-02"), end: date("08-04"), early: date("07-30", "14:30:00"),
      items: [productRow("SB-1002", "19.90", "2")], conditions: [conditionA] }
  ];
  if (kind === "pages") {
    for (let i = 1; i <= 11; i++) {
      activities.push({ ...activities[0], id: "ACT-" + String(i + 5).padStart(3, "0"), name: "分页测试 " + String(i).padStart(2, "0") });
    }
  }
  return copy(activities);
}

function normalizeTime(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return "";
  const seconds = value.length === 16 ? value + ":00" : value;
  const check = new Date(seconds + "Z");
  return Number.isFinite(check.valueOf()) && check.toISOString().slice(0, 19) === seconds ? seconds : "";
}

function statusAt(activity, now) {
  if (activity.early || now >= activity.end) return "ended";
  return now >= activity.start ? "active" : "pending";
}

function matches(activity, filters, now) {
  if (filters.id && activity.id !== filters.id) return false;
  if (filters.name && !activity.name.toLowerCase().includes(filters.name.toLowerCase())) return false;
  if (filters.status && statusAt(activity, now) !== filters.status) return false;
  for (const field of ["start", "end"]) {
    if (filters[field + "From"] && activity[field] < filters[field + "From"]) return false;
    if (filters[field + "To"] && activity[field] > filters[field + "To"]) return false;
  }
  if (!filters.productId && !filters.productName) return true;
  return activity.items.some(item =>
    (!filters.productId || item.id === filters.productId) &&
    (!filters.productName || item.name.toLowerCase().includes(filters.productName.toLowerCase()))
  );
}

function preview(condition) {
  if (!condition.from || !condition.to || !condition.items.length || !condition.rule) {
    return "请补齐付款查询时段、要检查的商品和参加规则。";
  }
  if (condition.to <= condition.from) return "付款查询结束时间须晚于开始时间。";
  const names = condition.items.map(id => products[id].name).join("、");
  const interval = "北京时间 " + displayTime(condition.from) + " 起、" + displayTime(condition.to) + " 前";
  const rule = condition.rule === "exclude" ? "时不能参加" : "才可参加";
  return "查询" + interval + "的付款记录。命中任一所选商品（" + names + "）" + rule + "。";
}

function validate(activity, now, editing) {
  const errors = {};
  if (!activity.name.trim()) errors.name = "请输入活动名称";
  if (!activity.start) errors.start = "请选择活动开始时间";
  if (!activity.end) errors.end = "请选择计划结束时间";
  else if (activity.end <= activity.start) errors.end = "计划结束时间须晚于活动开始时间";
  else if (activity.end <= now) errors.end = editing ? "计划结束时间须晚于保存时刻" : "活动结束时间已过，请修改后再发布";
  if (!activity.items.length) errors.items = "请至少添加一件促销商品";
  const seen = new Set();
  activity.items.forEach((item, i) => {
    if (seen.has(item.id)) errors["duplicate-" + i] = item.name + " 已在此活动中，请移除重复项";
    seen.add(item.id);
    const price = String(item.price).trim();
    if (!price) errors["price-" + i] = "请填写活动价";
    else if (!/^\d+(\.\d{1,2})?$/.test(price)) errors["price-" + i] = "请输入最多两位小数的金额";
    else if (Number(price) <= 0 || Number(price) >= item.original) {
      errors["price-" + i] = "活动价须大于 0 元且低于原价 " + money(item.original) + " 元";
    }
    if (!/^\d+$/.test(String(item.limit).trim()) || !Number.isSafeInteger(Number(item.limit)) || Number(item.limit) < 1) {
      errors["limit-" + i] = "每人限购须填写正整数";
    }
  });
  if (!activity.conditions.length) errors.conditions = "请至少添加一条参与条件";
  activity.conditions.forEach((condition, i) => {
    if (!condition.from) errors["from-" + i] = "请选择付款查询开始时间";
    if (!condition.to) errors["to-" + i] = "请选择付款查询结束时间";
    else if (condition.to <= condition.from) errors["to-" + i] = "付款查询结束时间须晚于开始时间";
    if (!condition.items.length) errors["check-" + i] = "请至少选择一件商品";
    if (!condition.rule) errors["rule-" + i] = "请选择参加规则";
  });
  return errors;
}
