<template>
  <div class="query-page">
    <!-- 顶部筛选栏 -->
    <section class="top-bar">
      <div class="top-filters">
        <div class="filter-item">
          <span class="filter-label">选择市</span>
          <el-select
            v-model="topForm.city"
            class="filter-control filter-control--short"
          >
            <el-option label="湖州市" value="huzhou" />
          </el-select>
        </div>
        <div class="filter-item">
          <span class="filter-label">选择区县</span>
          <el-select
            v-model="topForm.district"
            class="filter-control filter-control--short"
          >
            <el-option
              v-for="item in districtOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
      </div>
      <div class="top-actions">
        <!-- 数据下载：导出当前查询结果，表头结构与表格一致 -->
        <el-button
          class="action-btn"
          type="primary"
          :loading="exporting"
          :disabled="!canDownload || exporting"
          :title="canDownload ? '导出当前查询结果为 Excel' : '暂无可导出的查询结果'"
          @click="handleDownload"
        >
          <img src="../../../assets/queryPivot/download.png" class="btn-icon" />
          数据下载
        </el-button>
        <el-button class="action-btn" @click="handleClear">
          <img src="../../../assets/queryPivot/delete.png" class="btn-icon" />
          全部清空
        </el-button>
      </div>
    </section>

    <!-- 双查询面板 -->
    <div class="query-panels">
      <!-- 实况查询 -->
      <section class="query-card">
        <div class="query-card-title">
          <el-checkbox v-model="liveForm.enabled">实况查询</el-checkbox>
        </div>
        <div class="query-card-body">
          <div class="query-row query-row--time-range">
            <span class="row-label">时间范围</span>
            <div class="time-group">
              <el-date-picker
                v-model="liveForm.startDate"
                type="date"
                format="YYYY-MM-DD"
                value-format="YYYY-MM-DD"
                placeholder="选择日期"
                style="width: 130px;"
                class="date-control"
                :disabled-date="disabledPastDate"
              />
              <el-time-select
                v-model="liveForm.startHour"
                class="hour-control"
                start="00:00"
                step="01:00"
                end="23:00"
                :max-time="liveMaxTime(liveForm.startDate)"
                placeholder="时次"
                :clearable="false"
              />
            </div>
            <span class="row-sep">至</span>
            <div class="time-group">
              <el-date-picker
                v-model="liveForm.endDate"
                type="date"
                format="YYYY-MM-DD"
                value-format="YYYY-MM-DD"
                placeholder="选择日期"
                style="width: 130px;"
                class="date-control"
                :disabled-date="disabledPastDate"
              />
              <el-time-select
                v-model="liveForm.endHour"
                class="hour-control"
                start="00:00"
                step="01:00"
                end="23:00"
                :max-time="liveMaxTime(liveForm.endDate)"
                placeholder="时次"
                :clearable="false"
              />
            </div>
          </div>
          <div class="query-row">
            <span class="row-label">查询方式</span>
            <el-radio-group
              v-model="liveForm.queryMode"
              @change="handleLiveModeChange"
            >
              <el-radio value="hourly">小时查询</el-radio>
              <el-radio value="period">时段查询</el-radio>
            </el-radio-group>
          </div>
          <div class="query-row">
            <span class="row-label">要素选择</span>
            <el-checkbox-group
              v-model="liveForm.factors"
              class="factor-group"
            >
              <el-checkbox
                v-for="f in liveFactorOptions"
                :key="f.value"
                :value="f.value"
                :disabled="!f.supported"
                :title="f.supported ? '' : '接口暂不支持该要素'"
                >{{ f.label }}</el-checkbox
              >
            </el-checkbox-group>
          </div>
          <div class="query-row query-row--btn">
            <el-button
              class="query-submit"
              type="primary"
              :loading="liveLoading"
              @click="handleLiveQuery()"
              >查询</el-button
            >
          </div>
        </div>
      </section>

      <!-- 预报查询 -->
      <section class="query-card">
        <div class="query-card-title">
          <el-checkbox v-model="forecastForm.enabled">预报查询</el-checkbox>
        </div>
        <div class="query-card-body">
          <div class="query-row">
            <span class="row-label">起报时间</span>
            <div class="time-group">
              <el-date-picker
                v-model="forecastForm.startDate"
                type="date"
                format="YYYY-MM-DD"
                style="width: 150px;"
                value-format="YYYY-MM-DD"
                placeholder="选择日期"
                class="date-control"
                :disabled-date="disabledFutureDate"
              />
              <!-- 起报时次：默认当前整点，可选任意整点 -->
              <el-time-select
                v-model="forecastForm.startHour"
                class="hour-control"
                start="00:00"
                step="01:00"
                end="23:00"
                placeholder="时次"
                :clearable="false"
              />
            </div>
          </div>
          <div class="query-row">
            <span class="row-label">预报时效</span>
            <el-radio-group v-model="forecastForm.hourSelect">
              <el-radio value="hour12">12小时</el-radio>
              <el-radio value="hour24">24小时</el-radio>
            </el-radio-group>
          </div>
          <div class="query-row">
            <span class="row-label">要素选择</span>
            <el-checkbox-group
              v-model="forecastForm.factors"
              class="factor-group"
            >
              <el-checkbox
                v-for="f in factorOptions"
                :key="f.value"
                :value="f.value"
                :disabled="!f.supported"
                :title="f.supported ? '' : '接口暂未提供该要素数据'"
                >{{ f.label }}</el-checkbox
              >
            </el-checkbox-group>
          </div>
          <div class="query-row query-row--btn">
            <el-button
              class="query-submit"
              type="primary"
              :loading="forecastLoading"
              @click="handleForecastQuery()"
              >查询</el-button
            >
          </div>
        </div>
      </section>
    </div>

    <!-- 查询结果 -->
    <section class="result-panel">
      <div class="panel-title-block">
        <span class="panel-text" data-title="查询结果">查询结果</span>
        <span v-if="resultCount > 0" class="result-count">共 {{ resultCount }} 条 / {{ districtCount }} 个区县</span>
      </div>
      <div
        class="panel-body"
        v-loading="liveLoading || forecastLoading"
        element-loading-text="正在查询，请稍候…"
        element-loading-background="rgba(3, 29, 66, 0.88)"
      >
        <div class="table-wrap">
        <Transition name="result-fade" mode="out-in">
        <el-table
          :key="resultVersion"
          class="query-result-table"
          :data="pagedResultRows"
          :span-method="mergeResultRows"
          height="100%"
          size="default"
          border
          :empty-text="resultEmptyText"
        >
          <!-- 左侧信息列：固定不动 -->
          <el-table-column
            prop="district"
            label="区县"
            width="90"
            align="center"
            fixed="left"
          />
          <el-table-column
            prop="street"
            label="街道"
            width="110"
            align="center"
            fixed="left"
          />

          <!-- 实况数据：按时段动态生成多级表头 -->
          <el-table-column
            v-if="hasLiveColumns"
            label="实况数据"
            align="center"
          >
            <el-table-column
              v-for="slot in timeSlots"
              :key="slot"
              :label="formatSlotLabel(slot)"
              align="center"
            >
              <el-table-column
                v-if="liveColumnVisible.weather"
                :prop="`liveData.${slot}.weather`"
                label="天气状况"
                min-width="90"
                align="center"
              />
              <el-table-column
                v-if="liveColumnVisible.temp"
                :prop="`liveData.${slot}.temp`"
                label="气温(℃)"
                min-width="80"
                align="center"
              />
              <el-table-column
                v-if="liveColumnVisible.rain"
                :prop="`liveData.${slot}.rain`"
                :label="rainColumnLabel"
                min-width="110"
                align="center"
              />
              <el-table-column
                v-if="liveColumnVisible.wind"
                :prop="`liveData.${slot}.wind`"
                label="极大风速(m/s)"
                min-width="110"
                align="center"
              />
            </el-table-column>
          </el-table-column>

          <!-- 预报数据：直接展示 -->
          <el-table-column
            v-if="hasForecastColumns"
            label="预报数据"
            align="center"
          >
            <el-table-column :label="forecastRangeLabel" align="center">
              <el-table-column
                v-if="forecastColumnVisible.weather"
                prop="forecastWeather"
                label="天气状况"
                min-width="90"
                align="center"
              />
              <el-table-column
                v-if="forecastColumnVisible.temp"
                prop="forecastTemp"
                label="气温(℃)"
                min-width="80"
                align="center"
              />
              <el-table-column
                v-if="forecastColumnVisible.rain"
                prop="forecastRain"
                label="累计降水量(mm)"
                min-width="200"
                align="center"
              />
              <el-table-column
                v-if="forecastColumnVisible.wind"
                prop="forecastWind"
                label="极大风速(m/s)"
                min-width="110"
                align="center"
              />
            </el-table-column>
          </el-table-column>
        </el-table>
        </Transition>
        </div>
        <div class="pagination-bar" v-if="resultRows.length > 0">
          <el-pagination
            v-model:current-page="currentPage"
            v-model:page-size="pageSize"
            :page-sizes="[50, 100, 200]"
            :total="resultRows.length"
            layout="total, sizes, prev, pager, next, jumper"
            background
          />
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted, onUnmounted, onActivated, onDeactivated, watch } from "vue";
import { ElMessage } from "element-plus";
import dayjs from "dayjs";
import { columnLetter, downloadXlsx } from "@/utils/xlsxExport";
import {
  getHzElectriCityStationTownWeather,
  getHzElectriCityForecastTownWeather,
  type TownWeatherItem,
  type TownWeatherQueryType,
} from "@/api/queryPivot";

/** 预报可查询要素编码 */
type ForecastElement = "ww" | "tem" | "pre" | "windEx";

// 预报查询的要素选项
const factorOptions: Array<{
  value: string;
  label: string;
  element: ForecastElement;
  supported: boolean;
}> = [
  { value: "weather", label: "天气", element: "ww", supported: false },
  { value: "temp", label: "气温", element: "tem", supported: false },
  { value: "rain", label: "降水", element: "pre", supported: true },
  { value: "wind", label: "极大风速", element: "windEx", supported: false },
];

// 实况查询方式对应要素集
interface LiveFactorOption {
  value: string;
  label: string;
  element: "ww" | "pre" | "windEx" | "tem" | null;
  supported: boolean;
}

const liveFactorSets: Record<string, LiveFactorOption[]> = {
  hourly: [
    // 天气现象与预报查询的天气一致：接口暂未提供，默认置灰不可选
    { value: "weather", label: "天气现象", element: "ww", supported: false },
    { value: "hourlyRain", label: "小时降水", element: "pre", supported: true },
    { value: "maxWind", label: "极大风", element: "windEx", supported: true },
    { value: "avgTemp", label: "平均气温", element: "tem", supported: true },
  ],
  period: [
    { value: "weather", label: "天气现象", element: "ww", supported: false },
    { value: "totalRain", label: "累计降水", element: "pre", supported: true },
    { value: "maxWind", label: "极大风", element: "windEx", supported: true },
    { value: "avgTemp", label: "平均气温", element: "tem", supported: true },
    { value: "maxTemp", label: "最高气温", element: null, supported: false },
    { value: "minTemp", label: "最低气温", element: null, supported: false },
  ],
};

// 区县选项
const districtOptions = [
  { label: "市本级", value: "city", countyCode: "" },
  { label: "吴兴区", value: "wuxing", countyCode: "330502000000" },
  { label: "长兴县", value: "changxing", countyCode: "330522000000" },
  { label: "德清县", value: "deqing", countyCode: "330521000000" },
  { label: "安吉县", value: "anji", countyCode: "330523000000" },
  { label: "南浔区", value: "nanxun", countyCode: "330503000000" },
];

// 时间范围限制
function disabledPastDate(date: Date): boolean {
  const now = new Date();
  const min = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2, 0, 0, 0, 0);
  const max = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  return date < min || date > max;
}

function disabledFutureDate(date: Date): boolean {
  const now = new Date();
  const min = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const max = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2, 23, 59, 59, 999);
  return date < min || date > max;
}

function pad(n: number): string { return String(n).padStart(2, "0"); }
function formatDate(d: Date): string { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function hourText(date: Date): string { return `${pad(date.getHours())}:00`; }

const liveNow = ref(dayjs());
let liveClockTimer: ReturnType<typeof setInterval> | undefined;

function liveMaxTime(date: string): string | undefined {
  if (date !== liveNow.value.format("YYYY-MM-DD") || liveNow.value.hour() === 23) {
    return undefined;
  }
  return `${pad(liveNow.value.hour() + 1)}:00`;
}

function clampLiveHour(date: string, hour: string): string {
  if (
    date === liveNow.value.format("YYYY-MM-DD") &&
    Number(hour.slice(0, 2)) > liveNow.value.hour()
  ) {
    return hourText(liveNow.value.toDate());
  }
  return hour;
}

function defaultLiveRange() {
  const end = new Date();
  const start = new Date(end.getTime() - 60 * 60 * 1000);
  return {
    startDate: formatDate(start),
    startHour: hourText(start),
    endDate: formatDate(end),
    endHour: hourText(end),
  };
}

function defaultForecastIssue() {
  const now = new Date();
  return { date: formatDate(now), hour: hourText(now) };
}

const INITIAL_LIVE_RANGE = defaultLiveRange();
const INITIAL_FORECAST_ISSUE = defaultForecastIssue();
const FORECAST_DEFAULT_HOUR = hourText(new Date());

const topForm = reactive({ city: "huzhou", district: "city" });

const liveForm = reactive({
  enabled: true,
  startDate: INITIAL_LIVE_RANGE.startDate,
  startHour: INITIAL_LIVE_RANGE.startHour,
  endDate: INITIAL_LIVE_RANGE.endDate,
  endHour: INITIAL_LIVE_RANGE.endHour,
  queryMode: "hourly",
  // 天气现象默认不勾选（与预报查询一致，接口暂不支持该要素）
  factors: ["hourlyRain", "maxWind", "avgTemp"],
});

watch(
  [() => liveForm.startDate, () => liveForm.endDate, liveNow],
  () => {
    liveForm.startHour = clampLiveHour(liveForm.startDate, liveForm.startHour);
    liveForm.endHour = clampLiveHour(liveForm.endDate, liveForm.endHour);
  },
);

const forecastForm = reactive({
  enabled: true,
  startDate: INITIAL_FORECAST_ISSUE.date,
  startHour: INITIAL_FORECAST_ISSUE.hour,
  hourSelect: "hour12",
  factors: ["rain"] as string[],
});

const liveStartTime = computed(() => (liveForm.startDate && liveForm.startHour ? `${liveForm.startDate} ${liveForm.startHour}:00` : ""));
const liveEndTime = computed(() => (liveForm.endDate && liveForm.endHour ? `${liveForm.endDate} ${liveForm.endHour}:00` : ""));
const forecastStartTime = computed(() => (forecastForm.startDate && forecastForm.startHour ? `${forecastForm.startDate} ${forecastForm.startHour}:00` : ""));

const liveFactorOptions = computed(() => liveFactorSets[liveForm.queryMode] ?? []);

function handleLiveModeChange(mode: string) {
  const set = liveFactorSets[mode];
  if (set) {
    liveForm.factors = set.filter((f) => f.supported).map((f) => f.value);
  }
  if (queried.value && liveForm.enabled) {
    void handleLiveQuery();
  }
}

const currentCountyCode = computed(() => districtOptions.find((item) => item.value === topForm.district)?.countyCode ?? "");
const currentCountyName = computed(() => districtOptions.find((item) => item.value === topForm.district)?.label ?? "");

function buildElementsParam(): string {
  const selected = new Set(
    liveFactorOptions.value.filter((f) => f.supported && liveForm.factors.includes(f.value)).map((f) => f.element as string)
  );
  return ["ww", "pre", "windEx", "tem"].filter((key) => selected.has(key)).join(",");
}

const liveColumnVisible = computed(() => {
  const selected = buildElementsParam().split(",");
  return {
    weather: selected.includes("ww"),
    temp: selected.includes("tem"),
    rain: selected.includes("pre"),
    wind: selected.includes("windEx"),
  };
});

const rainColumnLabel = computed(() => liveForm.queryMode === "hourly" ? "小时降水(mm)" : "累计降水量(mm)");

function buildForecastElementsParam(): string {
  const selected = new Set<ForecastElement>(
    factorOptions.filter((f) => f.supported && forecastForm.factors.includes(f.value)).map((f) => f.element)
  );
  const order: ForecastElement[] = ["ww", "pre", "windEx", "tem"];
  return order.filter((key) => selected.has(key)).join(",");
}

const forecastColumnVisible = computed(() => {
  const selected = buildForecastElementsParam().split(",");
  return {
    weather: selected.includes("ww"),
    temp: selected.includes("tem"),
    rain: selected.includes("pre"),
    wind: selected.includes("windEx"),
  };
});

const queried = ref(false);
const forecastQueried = ref(false);
const liveError = ref("");
const forecastError = ref("");
const liveLoading = ref(false);
const forecastLoading = ref(false);
const exporting = ref(false);

// 分页：以固定页大小渲染平坦结果行，避免一次性挂载千级 DOM
const currentPage = ref(1);
const pageSize = ref(100);
// 结果交换时的淡入淡出版本号
const resultVersion = ref(0);

let liveRequestId = 0;
let forecastRequestId = 0;

const resultError = computed(() => [liveError.value, forecastError.value].filter(Boolean).join("；"));
const resultEmptyText = computed(() => {
  if (resultError.value) return `查询失败：${resultError.value}`;
  return queried.value || forecastQueried.value ? "该条件下暂无数据" : "请选择条件后查询";
});

// 核心数据结构变更：实况按时间片段横向展开
// 小时模式下列数随时间跨度线性增长，限制单页最多 48 个时段，防止生成上百列表格
const MAX_HOURLY_SLOTS = 48;
const timeSlots = ref<string[]>([]);
const liveDataMap = ref<Record<string, Record<string, { weather: string; temp: string; rain: string; wind: string }>>>({});
const forecastRowsMap = ref<Record<string, any>>({});

/** 表头时间文案跟随表单 */
const liveRangeLabel = computed(() => {
  if (!liveForm.startDate || !liveForm.endDate) return "实况数据";
  return `${liveForm.startDate} ${liveForm.startHour}~${liveForm.endDate} ${liveForm.endHour}`;
});

const forecastRangeLabel = computed(() => {
  if (!forecastForm.startDate || !forecastForm.startHour) return "";
  const hours = forecastForm.hourSelect === "hour24" ? 24 : 12;
  const start = dayjs(`${forecastForm.startDate} ${forecastForm.startHour}:00`);
  if (!start.isValid()) return "";
  const end = start.add(hours, "hour");
  return `${start.format("YYYY-MM-DD HH:mm")}~${end.format("YYYY-MM-DD HH:mm")}`;
});

/** 时次列 key 为 `YYYY-MM-DD HH:mm-HH:mm`（保证跨天不碰撞），展示为 `MM-DD HH:mm-HH:mm` */
function formatSlotLabel(slot: string): string {
  if (slot === "时段汇总") return slot;
  const match = /^\d{4}-(\d{2}-\d{2}) (\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(slot);
  return match ? `${match[1]} ${match[2]}-${match[3]}` : slot;
}

function toText(value: unknown): string {
  return value === null || value === undefined || value === "" ? "-" : String(value);
}

function toNumberText(value: unknown, digits = 1): string {
  if (value === null || value === undefined || value === "") return "-";
  const num = Number(value);
  return Number.isFinite(num) ? num.toFixed(digits) : "-";
}

function sortByCounty(list: TownWeatherItem[]): TownWeatherItem[] {
  return [...list].sort(
    (a, b) => String(a.countyCode).localeCompare(String(b.countyCode)) || String(a.townCode).localeCompare(String(b.townCode))
  );
}

function filterByCounty(list: TownWeatherItem[]): TownWeatherItem[] {
  const code = currentCountyCode.value;
  if (!code) return list;
  const name = currentCountyName.value;
  return list.filter((item) => {
    const itemCode = String(item.countyCode ?? "").trim();
    if (itemCode) return itemCode === code;
    const itemName = String(item.countyName ?? "");
    return itemName === name;
  });
}

const townKeyOf = (district: string, street: string) => `${district}|${street}`;

interface ResultRow {
  id: string;
  district: string;
  street: string;
  liveData: Record<string, { weather: string; temp: string; rain: string; wind: string }>;
  forecastWeather: string;
  forecastTemp: string;
  forecastRain: string;
  forecastWind: string;
}

// 区县排序表只依赖常量选项，提升到模块级避免每次重建
const districtOrder = new Map(districtOptions.map((item, index) => [item.label, index]));

const resultRows = computed<ResultRow[]>(() => {
  const map = new Map<string, ResultRow>();
  
  // 插入实况数据
  Object.keys(liveDataMap.value).forEach((key) => {
    const [district, street] = key.split("|");
    map.set(key, {
      id: key,
      district,
      street,
      liveData: liveDataMap.value[key],
      forecastWeather: "",
      forecastTemp: "",
      forecastRain: "",
      forecastWind: "",
    });
  });

  // 插入预报数据
  Object.keys(forecastRowsMap.value).forEach((key) => {
    const [district, street] = key.split("|");
    let target = map.get(key);
    if (!target) {
      target = { id: key, district, street, liveData: {}, forecastWeather: "", forecastTemp: "", forecastRain: "", forecastWind: "" };
      map.set(key, target);
    }
    const f = forecastRowsMap.value[key];
    target.forecastWeather = f.weather;
    target.forecastTemp = f.temp;
    target.forecastRain = f.rain;
    target.forecastWind = f.wind;
  });

  return Array.from(map.values()).sort((a, b) => {
    const districtDifference =
      (districtOrder.get(a.district) ?? Number.MAX_SAFE_INTEGER) -
      (districtOrder.get(b.district) ?? Number.MAX_SAFE_INTEGER);
    return districtDifference || a.district.localeCompare(b.district, "zh-CN") || a.street.localeCompare(b.street, "zh-CN");
  });
});

// 当前页切片：el-table 只挂载当前页的 DOM，区县合并仍基于完整排序结果
const pagedResultRows = computed(() => {
  const size = pageSize.value;
  const start = (currentPage.value - 1) * size;
  return resultRows.value.slice(start, start + size);
});

const resultCount = computed(() => resultRows.value.length);
const districtCount = computed(() => new Set(resultRows.value.map((row) => row.district)).size);

// 分页/尺寸变化时把合并计算按当前页重新定位
watch([currentPage, pageSize], () => {
  resultVersion.value += 1;
});

const hasLiveColumns = computed(() => {
  // 只有真正查出时段数据才显示实况
  if (timeSlots.value.length === 0) return false;
  return Object.values(liveColumnVisible.value).some(Boolean);
});

//ceshi
const hasForecastColumns = computed(
  () => Object.keys(forecastRowsMap.value).length > 0 && Object.values(forecastColumnVisible.value).some(Boolean),
);

// 仅需合并区县列
function mergeResultRows({ row, column, rowIndex }: { row: ResultRow; column: { property: string }; rowIndex: number }) {
  if (column.property !== "district") return;
  const data = resultRows.value;
  // 页内下标换算到完整结果集偏移，并限制合并范围在当前页，避免跨页合并丢单元格
  const pageStart = (currentPage.value - 1) * pageSize.value;
  const actualIndex = pageStart + rowIndex;
  const pageEnd = pageStart + pageSize.value;
  const previous = actualIndex > pageStart ? data[actualIndex - 1] : undefined;

  if (previous && previous.district === row.district) {
    return { rowspan: 0, colspan: 0 };
  }

  let rowspan = 1;
  for (let i = actualIndex + 1; i < data.length && i < pageEnd; i++) {
    if (data[i].district !== row.district) break;
    rowspan++;
  }
  return { rowspan, colspan: 1 };
}

async function handleLiveQuery(options: { silent?: boolean } = {}) {
  const { silent = false } = options;
  if (!liveForm.enabled) {
    if (!silent) ElMessage.warning("请先勾选实况查询");
    return;
  }
  if (!liveStartTime.value || !liveEndTime.value) {
    if (!silent) ElMessage.warning("请选择时间范围");
    return;
  }
  const latestAvailableTime = liveNow.value.startOf("hour");
  if (
    dayjs(liveStartTime.value).isAfter(latestAvailableTime) ||
    dayjs(liveEndTime.value).isAfter(latestAvailableTime)
  ) {
    if (!silent) ElMessage.warning("实况数据仅支持查询至当前时段");
    return;
  }
  
  const elements = buildElementsParam();
  if (!elements) {
    if (!silent) ElMessage.warning("请至少选择一个要素");
    return;
  }

  const startTime = dayjs(liveStartTime.value).startOf("hour").format("YYYYMMDDHHmmss");
  const endTime = dayjs(liveEndTime.value).startOf("hour").format("YYYYMMDDHHmmss");
  const queryType: TownWeatherQueryType = liveForm.queryMode === "hourly" ? "HOUR" : "RANGE";

  // 小时模式的列数随时间跨度增长，超过上限时保留当前数据并提示缩小范围
  if (queryType === "HOUR") {
    const slotCount = dayjs(endTime).diff(dayjs(startTime), "hour") + 1;
    if (slotCount > MAX_HOURLY_SLOTS) {
      if (!silent) ElMessage.warning(`小时模式最多支持 ${MAX_HOURLY_SLOTS} 个时段（当前 ${slotCount} 个），请缩小时间范围，已保留当前结果`);
      return;
    }
  }

  currentPage.value = 1;
  liveLoading.value = true;
  const requestId = ++liveRequestId;
  
  const params = {
    queryType,
    startTime,
    endTime,
    elements,
    ...(currentCountyCode.value ? { countyCode: currentCountyCode.value } : {}),
  };
  
  try {
    const res = await getHzElectriCityStationTownWeather(params);
    if (requestId !== liveRequestId) return;
    
    const list = filterByCounty(res.DS ?? []);
    const slotsSet = new Set<string>();
    const grouped: Record<string, any> = {};

    sortByCounty(list).forEach((item) => {
      const key = townKeyOf(item.countyName ?? "", item.townName ?? "");
      grouped[key] = grouped[key] || {};
      const times = Array.isArray(item.times) ? item.times : [];

      if (queryType === "RANGE") {
        const slotName = "时段汇总";
        slotsSet.add(slotName);
        grouped[key][slotName] = {
          weather: toText(item.ww?.[0]),
          temp: toNumberText(item.tem?.[0]),
          rain: toNumberText(item.pre?.[0]),
          wind: toNumberText(item.windEx?.[0]),
        };
      } else {
        times.forEach((time, index) => {
          const start = dayjs(time);
          const end = start.add(1, "hour");
          // key 带日期避免跨天碰撞（如 12-18 13:00-14:00），展示由 formatSlotLabel 负责
          const slotName = `${start.format("YYYY-MM-DD HH:mm")}-${end.format("HH:mm")}`;
          slotsSet.add(slotName);
          
          grouped[key][slotName] = {
            weather: toText(item.ww?.[index]),
            temp: toNumberText(item.tem?.[index]),
            rain: toNumberText(item.pre?.[index]),
            wind: toNumberText(item.windEx?.[index]),
          };
        });
      }
    });

    timeSlots.value = Array.from(slotsSet).sort((a, b) => {
      if (a === "时段汇总") return 1;
      if (b === "时段汇总") return -1;
      return a.localeCompare(b);
    });
    
    liveDataMap.value = grouped;
    queried.value = true;
    liveError.value = "";
    
    if (!list.length && !silent) {
      ElMessage.info(currentCountyCode.value ? "该区县暂无数据" : "该条件下暂无数据");
    } else if (!silent) {
      ElMessage.success(`实况查询完成，共 ${Object.keys(grouped).length} 个城镇`);
    }
  } catch (error) {
    if (requestId !== liveRequestId) return;
    liveDataMap.value = {};
    timeSlots.value = [];
    liveError.value = (error as Error)?.message || "实况查询失败";
    ElMessage.error("实况查询失败");
  } finally {
    if (requestId === liveRequestId) liveLoading.value = false;
  }
}

async function handleForecastQuery(options: { silent?: boolean } = {}) {
  const { silent = false } = options;
  if (!forecastForm.enabled) {
    if (!silent) ElMessage.warning("请先勾选预报查询");
    return;
  }
  if (!forecastStartTime.value) {
    if (!silent) ElMessage.warning("请选择起报时间");
    return;
  }
  const elements = buildForecastElementsParam();
  if (!elements) {
    if (!silent) ElMessage.warning("请至少选择一个要素");
    return;
  }

  forecastLoading.value = true;
  currentPage.value = 1;
  const requestId = ++forecastRequestId;
  const params = {
    ptime: dayjs(forecastStartTime.value).startOf("hour").format("YYYYMMDDHHmmss"),
    validTime: forecastForm.hourSelect === "hour24" ? "24" : "12",
    elements,
    ...(currentCountyCode.value ? { countyCode: currentCountyCode.value } : {}),
  };
  
  try {
    const res = await getHzElectriCityForecastTownWeather(params);
    if (requestId !== forecastRequestId) return;
    
    const list = filterByCounty(res.DS ?? []);
    const grouped: Record<string, any> = {};
    
    sortByCounty(list).forEach((item) => {
      const key = townKeyOf(item.countyName ?? "", item.townName ?? "");
      grouped[key] = {
        weather: toText(item.ww?.[0]),
        temp: toNumberText(item.tem?.[0]),
        rain: toNumberText(item.pre?.[0]),
        wind: toNumberText(item.windEx?.[0]),
      };
    });

    forecastRowsMap.value = grouped;
    forecastQueried.value = true;
    forecastError.value = "";
    
    if (!list.length && !silent) {
      ElMessage.info(currentCountyCode.value ? "该区县暂无预报数据" : "该条件下暂无预报数据");
    } else if (!silent) {
      ElMessage.success(`预报查询完成，共 ${Object.keys(grouped).length} 个城镇`);
    }
  } catch (error) {
    if (requestId !== forecastRequestId) return;
    forecastRowsMap.value = {};
    forecastError.value = (error as Error)?.message || "预报查询失败";
    ElMessage.error("预报查询失败");
  } finally {
    if (requestId === forecastRequestId) forecastLoading.value = false;
  }
}

function handleClear() {
  liveForm.startDate = "";
  liveForm.startHour = "00:00";
  liveForm.endDate = "";
  liveForm.endHour = "23:00";
  forecastForm.startDate = "";
  forecastForm.startHour = FORECAST_DEFAULT_HOUR;
  
  timeSlots.value = [];
  liveDataMap.value = {};
  forecastRowsMap.value = {};
  currentPage.value = 1;
  
  queried.value = false;
  forecastQueried.value = false;
  liveError.value = "";
  forecastError.value = "";
  ElMessage.info("已清空");
}

/** 结果表格的表头结构（区县/街道 → 实况数据[时次][要素] → 预报数据[时段][要素]） */
interface ExportColumn {
  /** 列标题（最细一级） */
  label: string;
  /** 取值：实况为 liveData[slot][key]，预报表头为行上的字段名 */
  read: (row: ResultRow) => string;
}

const canDownload = computed(() => resultRows.value.length > 0);

/** 导出用单元格：数值要素写成数字（Excel 里可直接求和），"-" 等占位保持文本 */
function toCellValue(value: string): string | number {
  const text = String(value ?? "").trim();
  if (!text) return "";
  // 只认普通十进制（可带负号），排除 01、1,234、15:00-16:00 这类
  if (!/^-?(0|[1-9]\d*)(\.\d+)?$/.test(text)) return text;
  const numeric = Number(text);
  return Number.isFinite(numeric) ? numeric : text;
}

function buildExportColumns(): { live: Array<ExportColumn & { slot: string }>; forecast: ExportColumn[] } {
  const live: Array<ExportColumn & { slot: string }> = [];
  if (hasLiveColumns.value) {
    const visible = liveColumnVisible.value;
    timeSlots.value.forEach((slot) => {
      if (visible.weather) {
        live.push({ slot, label: "天气状况", read: (row) => row.liveData?.[slot]?.weather ?? "-" });
      }
      if (visible.temp) {
        live.push({ slot, label: "气温(℃)", read: (row) => row.liveData?.[slot]?.temp ?? "-" });
      }
      if (visible.rain) {
        live.push({ slot, label: rainColumnLabel.value, read: (row) => row.liveData?.[slot]?.rain ?? "-" });
      }
      if (visible.wind) {
        live.push({ slot, label: "极大风速(m/s)", read: (row) => row.liveData?.[slot]?.wind ?? "-" });
      }
    });
  }

  const forecast: ExportColumn[] = [];
  if (hasForecastColumns.value) {
    const visible = forecastColumnVisible.value;
    if (visible.weather) forecast.push({ label: "天气状况", read: (row) => row.forecastWeather || "-" });
    if (visible.temp) forecast.push({ label: "气温(℃)", read: (row) => row.forecastTemp || "-" });
    if (visible.rain) forecast.push({ label: "累计降水量(mm)", read: (row) => row.forecastRain || "-" });
    if (visible.wind) forecast.push({ label: "极大风速(m/s)", read: (row) => row.forecastWind || "-" });
  }

  return { live, forecast };
}

async function handleDownload() {
  const rows = resultRows.value;
  if (!rows.length) {
    ElMessage.warning("暂无可下载的查询结果，请先查询");
    return;
  }
  if (exporting.value) return;
  exporting.value = true;
  try {
  const { live, forecast } = buildExportColumns();
  const totalColumns = 2 + live.length + forecast.length;
  // 有数据分组时表头三级（分组 → 时次/时段 → 要素），否则只有一级
  const headerRowCount = live.length || forecast.length ? 3 : 1;
  const headerRows: string[][] = Array.from({ length: headerRowCount }, () =>
    new Array<string>(totalColumns).fill(""),
  );
  const merges: string[] = [];

  headerRows[0][0] = "区县";
  headerRows[0][1] = "街道";
  if (headerRowCount > 1) {
    merges.push(`A1:A${headerRowCount}`, `B1:B${headerRowCount}`);
  }

  const letter = columnLetter;
  let cursor = 2;

  if (live.length) {
    headerRows[0][cursor] = "实况数据";
    if (headerRowCount > 1 && live.length > 1) {
      merges.push(`${letter(cursor)}1:${letter(cursor + live.length - 1)}1`);
    }
    // 第二行：每个时次合并其下的要素列
    const liveStart = cursor;
    let slotStart = liveStart;
    while (slotStart < liveStart + live.length) {
      const slot = live[slotStart - liveStart].slot;
      let slotEnd = slotStart;
      while (slotEnd + 1 < liveStart + live.length && live[slotEnd + 1 - liveStart].slot === slot) {
        slotEnd += 1;
      }
      headerRows[1][slotStart] = formatSlotLabel(slot);
      if (slotEnd > slotStart) {
        merges.push(`${letter(slotStart)}2:${letter(slotEnd)}2`);
      }
      slotStart = slotEnd + 1;
    }
    live.forEach((column, index) => {
      headerRows[2][liveStart + index] = column.label;
    });
    cursor += live.length;
  }

  if (forecast.length) {
    headerRows[0][cursor] = "预报数据";
    if (headerRowCount > 1 && forecast.length > 1) {
      merges.push(`${letter(cursor)}1:${letter(cursor + forecast.length - 1)}1`);
    }
    if (headerRowCount > 1) {
      headerRows[1][cursor] = forecastRangeLabel.value;
      if (forecast.length > 1) {
        merges.push(`${letter(cursor)}2:${letter(cursor + forecast.length - 1)}2`);
      }
    }
    forecast.forEach((column, index) => {
      headerRows[headerRowCount - 1][cursor + index] = column.label;
    });
  }

  // 数据行：区县连续相同则纵向合并
  const dataStartRow = headerRowCount + 1;
  const dataRows: Array<Array<string | number>> = rows.map((row) => [
    row.district,
    row.street,
    ...live.map((column) => toCellValue(column.read(row))),
    ...forecast.map((column) => toCellValue(column.read(row))),
  ]);

  let rowCursor = 0;
  while (rowCursor < rows.length) {
    let end = rowCursor;
    while (end + 1 < rows.length && rows[end + 1].district === rows[rowCursor].district) {
      end += 1;
    }
    if (end > rowCursor) {
      merges.push(`A${dataStartRow + rowCursor}:A${dataStartRow + end}`);
    }
    rowCursor = end + 1;
  }

  const columns = [
    { width: 12 },
    { width: 18 },
    ...live.map(() => ({ width: Math.max(12, rainColumnLabel.value.length + 2) })),
    ...forecast.map(() => ({ width: 16 })),
  ];

  const stamp = dayjs().format("YYYYMMDDHHmm");
  await downloadXlsx({
    fileName: `气象数据查询_${stamp}.xlsx`,
    sheets: [
      {
        name: "查询结果",
        columns,
        rows: [...headerRows, ...dataRows],
        merges,
        headerRowCount,
      },
    ],
  });
  ElMessage.success(`已导出 ${rows.length} 条记录`);
  } catch (error) {
    ElMessage.error(`导出失败：${(error as Error)?.message || "未知错误"}`);
  } finally {
    exporting.value = false;
  }
}

function startLiveClock() {
  if (liveClockTimer) return;
  liveClockTimer = setInterval(() => {
    liveNow.value = dayjs();
  }, 30_000);
}

function stopLiveClock() {
  if (liveClockTimer) {
    clearInterval(liveClockTimer);
    liveClockTimer = undefined;
  }
}

onMounted(() => {
  startLiveClock();
  if (liveForm.enabled) void handleLiveQuery({ silent: true });
  if (forecastForm.enabled) void handleForecastQuery({ silent: true });
});

// keep-alive 失活时暂停 30s 时钟，避免后台组件持续触发更新
onActivated(startLiveClock);
onDeactivated(stopLiveClock);

onUnmounted(stopLiveClock);

watch(
  () => topForm.district,
  () => {
    if (liveForm.enabled) void handleLiveQuery({ silent: true });
    if (forecastForm.enabled) void handleForecastQuery({ silent: true });
  },
);
</script>

<style lang="less" scoped>
/* ==========================================================================
   核心布局限制：确保整个页面不产生外部滚动，强制滚动条出现在表格内部
   ========================================================================== */
.query-page {
  flex: 1;
  height: 100%; /* 强制占满父容器 */
  min-height: 0; 
  display: flex;
  flex-direction: column;
  gap: clamp(0.7rem, 1.2vw, 1.1rem);
  border: 1px solid rgba(42, 156, 238, 0.28);
  border-radius: 0.3rem;
  padding: 0.8rem;
  overflow: hidden; /* 🔥 关键：禁止外层滚动 */
  background: linear-gradient(180deg, rgba(15, 70, 130, 0.78), rgba(6, 35, 77, 0.76));
}

.top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.6rem 1rem;
  border-radius: 0.3rem;
  flex-shrink: 0; /* 防止被挤压 */
}

.top-filters {
  display: flex;
  gap: clamp(1rem, 1.5vw, 2rem);
}

.top-actions {
  display: flex;
  gap: 0.7rem;
}

.filter-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.filter-label {
  color: #9bcaf5;
  font-size: clamp(0.85rem, 0.85vw, 1rem);
  white-space: nowrap;
}

.filter-control--short {
  width: 9rem;
}

.action-btn {
  width: clamp(6rem, 12vw, 7.5rem);
  height: clamp(2rem, 2.8vh, 2.6rem);
  padding: 0 0.9rem;
  font-size: clamp(0.8rem, 0.8vw, 0.92rem);
  background-color: #013764 !important;
  border-color: #368de4 !important;
  color: #fff;
}

.btn-icon {
  width: 1rem;
  height: 1rem;
  margin-right: 0.4rem;
}

.query-panels {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: clamp(0.7rem, 1.2vw, 1.1rem);
  flex-shrink: 0; /* 防止被挤压 */
}

.query-card {
  background: rgba(10, 45, 92, 0.5);
  border: 1px solid rgba(42, 156, 238, 0.28);
  border-radius: 0.3rem;
  overflow: hidden;
}

.query-card-title {
  padding: 0.6rem 1rem;
  background: rgba(19, 79, 146, 0.4);
  border-bottom: 1px solid rgba(42, 156, 238, 0.22);
}

.query-card-body {
  padding: 0.8rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.query-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
}

.row-label {
  color: #9bcaf5;
  font-size: clamp(0.82rem, 0.82vw, 0.95rem);
  white-space: nowrap;
  min-width: 4.5rem;
}

.row-sep {
  color: #9bcaf5;
  font-size: clamp(0.82rem, 0.82vw, 0.95rem);
}

.date-control {
  width: 9.6rem;
}

.time-group {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.query-row--time-range {
  flex-wrap: nowrap;
  gap: 0.4rem;
}

.query-row--time-range .row-label {
  min-width: 3.5rem;
}

.query-row--time-range .time-group {
  flex: 0 0 auto;
  min-width: 0;
  gap: 0.35rem;
}

.query-row--time-range .date-control {
  width: 130px;
  min-width: 0;
  flex: 0 0 130px;
}

.query-row--time-range .hour-control {
  width: 7.5rem;
  flex: 0 0 7.5rem;
}

.hour-control {
  width: 7.6rem;
}

.date-control,
.hour-control {
  font-size: 0.9rem;
}

:deep(.date-control .el-input__inner),
:deep(.hour-control .el-input__inner),
:deep(.hour-control .el-select__selected-item) {
  font-size: 0.9rem;
  font-family: inherit;
}

.factor-group {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.query-row--btn {
  justify-content: center;
  padding-top: 0.3rem;
}

.query-submit {
  min-width: 7rem;
  height: clamp(1.7rem, 2.8vh, 2rem);
}

/* ==========================================================================
   结果面板：限制 flex 高度，让内部表格接管滚动
   ========================================================================== */
.result-panel {
  flex: 1 1 auto;
  min-height: 0; /* 🔥 关键：允许面板被压缩 */
  display: flex;
  flex-direction: column;
  background: rgba(10, 45, 92, 0.4);
  border: 1px solid rgba(42, 156, 238, 0.28);
  border-radius: 0.3rem;
  overflow: hidden;
}

.result-panel .panel-title-block {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 0.8rem;
  padding: 0.55rem 1rem;
  background: rgba(19, 79, 146, 0.4);
  border-bottom: 1px solid rgba(42, 156, 238, 0.22);
}

.result-panel .panel-text {
  color: #cfe6f5;
  font-size: clamp(0.9rem, 0.9vw, 1.05rem);
  font-weight: 600;
}

.result-panel .result-count {
  color: #6fb6e0;
  font-size: clamp(0.72rem, 0.72vw, 0.85rem);
}

.result-panel .panel-body {
  flex: 1;
  min-height: 0; /* 🔥 关键：让表格填满剩余空间 */
  padding: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.table-wrap {
  flex: 1;
  min-height: 0;
}

.pagination-bar {
  flex: 0 0 auto;
  display: flex;
  justify-content: flex-end;
  padding: 0.35rem 0.75rem;
  background: rgba(3, 29, 66, 0.9);
  border-top: 1px solid rgba(42, 156, 238, 0.22);
}

.pagination-bar :deep(.el-pagination) {
  --el-pagination-bg-color: #0a2d5c;
  --el-pagination-button-bg-color: #0a2d5c;
  --el-pagination-text-color: #cfe6f5;
  --el-pagination-button-color: #cfe6f5;
  --el-fill-color-blank: #0a2d5c;
}

.result-fade-enter-active,
.result-fade-leave-active {
  transition: opacity 0.18s ease;
}
.result-fade-enter-from,
.result-fade-leave-to {
  opacity: 0;
}

/* ==========================================================================
   表格样式：表头保持独立，只有表体滚动
   ========================================================================== */
.query-result-table {
  height: 100%; /* 强制占满父容器，触发内部滚动条 */
  background-color: #031d42;
  color: #cfe6f5;
  font-size: clamp(0.78rem, 0.8vw, 0.92rem);
  --el-table-bg-color: #031d42;
  --el-table-tr-bg-color: #031d42;
  --el-table-border-color: rgba(42, 156, 238, 0.22);
  --el-table-text-color: #cfe6f5;
  --el-table-header-text-color: #fff;
  --el-table-row-hover-bg-color: rgba(34, 167, 255, 0.18);
  --el-fill-color-lighter: #031d42;
  --el-fill-color-blank: #031d42;

  /* 滚动条样式 */
  :deep(.el-scrollbar__thumb) {
    background-color: rgba(42, 156, 238, 0.6) !important;
    opacity: 1 !important;
  }
  :deep(.el-scrollbar__bar.is-horizontal) {
    height: 8px;
    bottom: 2px;
  }

  :deep(.el-table__inner-wrapper) {
    background: #031d42;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  :deep(.el-table__header-wrapper) {
    flex: 0 0 auto;
  }

  :deep(.el-table__body-wrapper) {
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
  }

  :deep(.el-table::before) {
    background: rgba(42, 156, 238, 0.28);
  }

  /* 表头单元格背景加深，防止下方数据透底 */
  :deep(.el-table__header-wrapper th.el-table__cell) {
    background: #114784 !important;
    color: #fff;
    font-weight: 600;
    letter-spacing: 0.03em;
    border-color: rgba(120, 190, 255, 0.28);
    border-right: 1px solid rgba(120, 190, 255, 0.28) !important;
    border-bottom: 1px solid rgba(120, 190, 255, 0.32);
  }

  /* 多级表头第一级加深 */
  :deep(.el-table__header-wrapper thead tr:nth-child(1) th.el-table__cell) {
    background: #093769 !important;
    color: #eaf6ff;
    font-weight: 700;
  }

  :deep(.el-table__header-wrapper thead tr:nth-child(n + 2) th.el-table__cell) {
    background: #114784 !important;
    color: #dfefff;
  }

  /* 表体单元格 */
  :deep(.el-table__body-wrapper td.el-table__cell) {
    background: #031d42 !important;
    color: #cfe6f5;
    border-color: rgba(120, 190, 255, 0.22);
    border-right: 1px solid rgba(120, 190, 255, 0.22) !important;
    border-bottom: 1px solid rgba(120, 190, 255, 0.28);
  }

  /* 合并后的区县单元格，文字吸顶 */
  :deep(.el-table__body-wrapper td.el-table__cell[rowspan]:not([rowspan="1"])) {
    vertical-align: top;
  }

  :deep(.el-table__body-wrapper td.el-table__cell[rowspan]:not([rowspan="1"]) .cell) {
    position: sticky;
    top: 0;
    padding-top: 0.6rem;
    padding-bottom: 0.6rem;
  }

  /* hover 高亮 */
  :deep(.el-table__body tr:hover > td.el-table__cell) {
    background: rgba(34, 167, 255, 0.18) !important;
  }

  /* fixed 左侧列背景保障 */
  :deep(.el-table__fixed), 
  :deep(.el-table-fixed-column--left) {
    background: #031d42 !important;
    box-shadow: 2px 0 6px rgba(0, 0, 0, 0.3);
    z-index: 10;
  }

  :deep(.el-table__fixed .el-table__body-wrapper td.el-table__cell),
  :deep(.el-table-fixed-column--left td.el-table__cell) {
    background: #031d42 !important;
  }
  
  /* 悬浮时 fixed 列的背景也要变色 */
  :deep(.el-table__body tr:hover > td.el-table-fixed-column--left) {
    background: #103b6b !important;
  }
}

/* ==========================================================================
   表单控件深色主题覆盖
   ========================================================================== */
:deep(.el-select .el-input__wrapper),
:deep(.el-date-editor) {
  background: rgba(0, 57, 103, 0.9) !important;
  box-shadow: none !important;
}

:deep(.el-select .el-select__wrapper) {
  background: rgba(0, 57, 103, 0.9) !important;
  border: 1px solid rgba(3, 76, 188, 1);
  box-shadow: none !important;
  color: #fff;
}

:deep(.el-select .el-input__suffix) {
  background: transparent !important;
  border: none !important;
}

:deep(.el-input__inner) {
  color: #dff8ff;
  background: transparent;
}

:deep(.el-date-editor.el-input),
:deep(.el-date-editor.el-input__wrapper) {
  background: rgba(0, 57, 103, 0.9) !important;
}

:deep(.el-date-editor .el-input__wrapper) {
  background: rgba(0, 57, 103, 0.9) !important;
  box-shadow: none !important;
  border: 1px solid rgba(51, 110, 199, 0.6);
}

:deep(.el-date-editor .el-range-separator) {
  background: transparent !important;
  color: #9bcaf5;
}

:deep(.el-date-editor .el-range-input) {
  background: transparent !important;
  color: #dff8ff;
}

:deep(.el-date-editor .el-input__icon) {
  color: #9bcaf5;
}

:deep(.el-checkbox__label) {
  color: #cfe6f5;
}

:deep(.el-checkbox__inner) {
  background: transparent;
  border-color: rgba(51, 110, 199, 0.6);
}

:deep(.el-checkbox__input.is-checked .el-checkbox__inner) {
  background: #2a7eff;
  border-color: #2a7eff;
}

:deep(.el-radio__label) {
  color: #cfe6f5;
}

:deep(.el-radio__inner) {
  background: transparent;
  border-color: rgba(51, 110, 199, 0.6);
}

:deep(.el-radio__input.is-checked .el-radio__inner) {
  background: #2a7eff;
  border-color: #2a7eff;
}

:deep(.el-radio__input.is-checked + .el-radio__label) {
  color: #fff;
}

:deep(.el-select__selected-item.el-select__placeholder) {
  color: #fff !important;
  font-size: clamp(0.8rem, 0.8vw, 0.92rem);
}

:deep(.hour-control .el-select__selected-item.el-select__placeholder) {
  font-size: 0.9rem;
  font-family: inherit;
}
</style>

<!-- 全局样式：修复弹窗层级及深色主题 -->
<style lang="less">
.el-select__popper.el-popper,
.el-picker__popper.el-popper {
  background: #031d42 !important;
  border: 1px solid rgba(42, 156, 238, 0.4) !important;

  .el-popper__arrow::before {
    background: #031d42 !important;
    border-top-color: rgba(42, 156, 238, 0.4) !important;
    border-left-color: rgba(42, 156, 238, 0.4) !important;
  }
}

.el-select-dropdown__item {
  background-color: transparent !important;
  color: #cfe6f5;

  &.is-selected,
  &:hover,
  &.is-hovering,
  &.is-selected.is-hovering {
    background-color: rgba(34, 167, 255, 0.18) !important;
    color: #fff;
  }
}

.el-date-picker,
.el-picker-panel.el-date-picker {
  background: #031d42 !important;
  color: #cfe6f5;
  border-color: rgba(42, 156, 238, 0.4) !important;
  --el-fill-color-light: transparent;
  --el-fill-color-blank: transparent;
  --el-bg-color: #031d42;
  --el-bg-color-overlay: #031d42;

  .el-date-picker__header-label,
  .el-date-table th {
    color: #9bcaf5;
  }

  .el-date-table td {
    background: transparent;
  }

  .el-date-table td div {
    background: transparent;
  }

  .el-date-table td.current:not(.disabled) div {
    background: none !important;
    color: #2a7eff;
  }

  .el-date-table td.in-range div,
  .el-date-table td.in-range div:hover {
    background: rgba(34, 167, 255, 0.2);
  }

  .el-date-table td.available:hover div,
  .el-date-table td div:hover {
    background: rgba(34, 167, 255, 0.18);
  }
}

.el-picker-panel__footer,
.el-time-panel__footer {
  background: #031d42 !important;
  border-top: 1px solid rgba(42, 156, 238, 0.28) !important;

  .el-button {
    background: #013764 !important;
    border-color: #368de4 !important;
    color: #fff;

    &.is-plain {
      background: transparent !important;
      color: #9bcaf5;
    }

    &:hover {
      background: #02539b !important;
    }
  }
}

.el-time-panel {
  background: #031d42 !important;
  border-color: rgba(42, 156, 238, 0.4) !important;
  color: #cfe6f5;
  --el-fill-color-light: transparent;
  --el-fill-color-blank: transparent;

  .el-time-spinner__wrapper {
    background: #031d42;
  }

  .el-time-spinner__wrapper .el-scrollbar__wrap {
    background: #031d42;
  }

  .el-time-spinner__wrapper .el-scrollbar__view {
    background: #031d42;
  }

  .el-time-spinner__item {
    background: transparent !important;
    color: #cfe6f5;

    &.is-active {
      color: #fff;
    }

    &:hover:not(.disabled) {
      background: rgba(34, 167, 255, 0.18) !important;
    }
  }

  .el-time-panel__btn {
    color: #9bcaf5;

    &.confirm {
      color: #2a7eff;
    }
  }
}

.el-date-picker__time-header {
  border-bottom: 1px solid rgba(42, 156, 238, 0.4) !important;
}
.el-date-table th {
  border-bottom: 1px solid rgba(42, 156, 238, 0.4) !important;
}
</style>

<style lang="less">
.el-select__popper.el-popper,
.el-picker__popper.el-popper {
  background: #031d42 !important;
  border: 1px solid rgba(42, 156, 238, 0.4) !important;

  .el-popper__arrow::before {
    background: #031d42 !important;
    border-top-color: rgba(42, 156, 238, 0.4) !important;
    border-left-color: rgba(42, 156, 238, 0.4) !important;
  }
}

.el-select-dropdown__item {
  background-color: transparent !important;
  color: #cfe6f5;

  &.is-selected,
  &:hover,
  &.is-hovering,
  &.is-selected.is-hovering {
    background-color: rgba(34, 167, 255, 0.18) !important;
    color: #fff;
  }
}

// 日期选择器面板（含时间选择，teleport 到 body，必须用非 scoped）
.el-date-picker,
.el-picker-panel.el-date-picker {
  background: #031d42 !important;
  color: #cfe6f5;
  border-color: rgba(42, 156, 238, 0.4) !important;
  --el-fill-color-light: transparent;
  --el-fill-color-blank: transparent;
  --el-bg-color: #031d42;
  --el-bg-color-overlay: #031d42;

  .el-date-picker__header-label,
  .el-date-table th {
    color: #9bcaf5;
  }

  .el-date-table td {
    background: transparent;
  }

  .el-date-table td div {
    background: transparent;
  }

  .el-date-table td.current:not(.disabled) div {
    background: none !important;
    color: #2a7eff;
  }

  .el-date-table td.in-range div,
  .el-date-table td.in-range div:hover {
    background: rgba(34, 167, 255, 0.2);
  }

  .el-date-table td.available:hover div,
  .el-date-table td div:hover {
    background: rgba(34, 167, 255, 0.18);
  }
}

// 日期/时间选择器底部确认区
.el-picker-panel__footer,
.el-time-panel__footer {
  background: #031d42 !important;
  border-top: 1px solid rgba(42, 156, 238, 0.28) !important;

  .el-button {
    background: #013764 !important;
    border-color: #368de4 !important;
    color: #fff;

    &.is-plain {
      background: transparent !important;
      color: #9bcaf5;
    }

    &:hover {
      background: #02539b !important;
    }
  }
}

// 时间选择面板
.el-time-panel {
  background: #031d42 !important;
  border-color: rgba(42, 156, 238, 0.4) !important;
  color: #cfe6f5;
  --el-fill-color-light: transparent;
  --el-fill-color-blank: transparent;

  .el-time-spinner__wrapper {
    background: #031d42;
  }

  .el-time-spinner__wrapper .el-scrollbar__wrap {
    background: #031d42;
  }

  .el-time-spinner__wrapper .el-scrollbar__view {
    background: #031d42;
  }

  .el-time-spinner__item {
    background: transparent !important;
    color: #cfe6f5;

    &.is-active {
      color: #fff;
    }

    &:hover:not(.disabled) {
      background: rgba(34, 167, 255, 0.18) !important;
    }
  }

  .el-time-panel__btn {
    color: #9bcaf5;

    &.confirm {
      color: #2a7eff;
    }
  }
}

.el-date-picker__time-header {
  border-bottom: 1px solid rgba(42, 156, 238, 0.4) !important;
}
.el-date-table th {
  border-bottom: 1px solid rgba(42, 156, 238, 0.4) !important;
}
</style>
