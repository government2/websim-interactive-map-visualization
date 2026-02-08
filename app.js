import * as d3 from "d3";
import { feature, merge as topoMerge } from "topojson-client";
import { stateValues } from "./stateData.js";

const svg = d3.select("#map");
const tooltip = d3.select("#tooltip");
const legendEl = d3.select("#legend");
const width = 975, height = 610;

let topoGlobal = null;
let geomByIdGlobal = null;

async function draw() {
  // load topology for US states
  const topo = await fetch("https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json").then(r=>r.json());
  topoGlobal = topo;
  const states = feature(topo, topo.objects.states);

  // map id -> geometry for later merging
  const geometries = topo.objects.states.geometries;
  const geomById = new Map(geometries.map(g => [g.id.toString().padStart(2,"0"), g]));
  geomByIdGlobal = geomById;

  // derive data range
  const values = Object.values(stateValues).map(d=>d.value);
  const vmin = d3.min(values), vmax = d3.max(values);

  const color = d3.scaleSequential(d3.interpolateYlOrRd).domain([vmin, vmax]);

  // projection & path (scale to viewBox)
  const projection = d3.geoAlbersUsa().scale(1280).translate([487.5, 305]);
  const path = d3.geoPath().projection(projection);

  svg.selectAll("*").remove();

  // group containers
  const mergedOverlay = svg.append("g").attr("id","dynamic-merged-overlay");
  const stateGroup = svg.append("g").attr("id","states-group");

  // track shift selection
  const selected = new Set();

  // individual state paths
  stateGroup.selectAll("path")
    .data(states.features)
    .join("path")
    .attr("class","state")
    .attr("d", path)
    .attr("fill", d => {
      const id = d.id.toString().padStart(2,"0");
      const v = stateValues[id] && stateValues[id].value;
      return v != null ? color(v) : "#eee";
    })
    .attr("data-id", d => d.id.toString().padStart(2,"0"))
    .on("pointerenter pointermove", (event, d) => {
      const id = d.id.toString().padStart(2,"0");
      const info = stateValues[id];
      const val = info ? info.value : "No data";
      const name = info ? info.name : "Unknown";
      tooltip.style("display", "block")
        .html(`<strong>${name}</strong><div style="opacity:.9">${val}</div>`);
      moveTooltip(event);
      d3.select(event.currentTarget).raise().attr("stroke-width",1.6);
    })
    .on("pointerleave", (event) => {
      tooltip.style("display","none");
      d3.select(event.currentTarget).attr("stroke-width",0.6);
    })
    .on("click", (event, d) => {
      const id = d.id.toString().padStart(2,"0");
      const info = stateValues[id];
      const name = info ? info.name : "Unknown";

      // If Shift is held, treat as selection for merging
      if (event.shiftKey) {
        toggleSelectState(id);
        event.stopPropagation();
        return;
      }

      // normal click behaviour
      alert(`${name}\nValue: ${info ? info.value : "No data"}`);
    });

  // helper: toggle selection and when two selected, build merged overlay
  function toggleSelectState(id) {
    const el = stateGroup.selectAll("path").filter(function() { return this.getAttribute("data-id") === id; });
    if (selected.has(id)) {
      selected.delete(id);
      el.classed("selected", false).attr("stroke", "#fff");
    } else {
      if (selected.size >= 2) {
        // if already two, clear and start new selection
        clearSelections();
      }
      selected.add(id);
      el.classed("selected", true).attr("stroke", "#000");
    }
    updateMergedOverlay();
  }

  function clearSelections() {
    selected.clear();
    stateGroup.selectAll("path").classed("selected", false).attr("stroke", "#fff");
    mergedOverlay.selectAll("*").remove();
  }

  function updateMergedOverlay() {
    mergedOverlay.selectAll("*").remove();
    if (selected.size === 2) {
      // get the two geometries and merge
      const ids = Array.from(selected);
      const geoms = ids.map(id => geomById.get(id)).filter(Boolean);
      if (geoms.length === 2) {
        const merged = topoMerge(topo, geoms);

        // Create a filled merged shape
        mergedOverlay.selectAll("path.merged-fill")
          .data([merged])
          .join("path")
          .attr("class", "merged merged-fill")
          .attr("d", path)
          .attr("fill", () => {
            const avg = ids.reduce((s,id)=> s + (stateValues[id] ? stateValues[id].value : 0),0) / ids.length;
            return color(avg);
          })
          .attr("pointer-events", "auto")
          .on("pointerenter pointermove", (event, d) => {
            const names = ids.map(id => stateValues[id] ? stateValues[id].name : id).join(", ");
            const avg = Math.round(ids.reduce((s,id)=> s + (stateValues[id] ? stateValues[id].value : 0),0) / ids.length);
            tooltip.style("display", "block").html(`<strong>Merged</strong><div style="opacity:.9">Avg: ${avg}</div><div style="opacity:.8;font-size:12px">${names}</div>`);
            moveTooltip(event);
            // raise both fill and border for visual prominence
            mergedOverlay.selectAll(".merged-fill, .merged-border").raise().attr("stroke-width",2);
          })
          .on("pointerleave", (event) => {
            tooltip.style("display","none");
            mergedOverlay.selectAll(".merged-fill, .merged-border").attr("stroke-width",1.2);
          })
          .on("click", (event, d) => {
            const names = ids.map(id => stateValues[id] ? stateValues[id].name : id).join(", ");
            alert(`Merged states:\n${names}`);
          });

        // Add a crisp outer border for the merged shape (no fill)
        mergedOverlay.selectAll("path.merged-border")
          .data([merged])
          .join("path")
          .attr("class", "merged merged-border")
          .attr("d", path)
          .attr("fill", "none")
          .attr("stroke", "#222")
          .attr("stroke-linejoin", "round")
          .attr("stroke-linecap", "round")
          .attr("stroke-width", 2)
          .attr("pointer-events", "none");

        // visually hide the two individual states' fills to emphasize merged shape
        stateGroup.selectAll("path").filter(function() {
          return ids.includes(this.getAttribute("data-id"));
        }).attr("fill", "#f0f0f0").attr("opacity", 0.6);
      }
    } else {
      // restore fills when not merged
      stateGroup.selectAll("path").attr("opacity", 1).attr("fill", d => {
        const id = d.id.toString().padStart(2,"0");
        const v = stateValues[id] && stateValues[id].value;
        return v != null ? color(v) : "#eee";
      }).attr("stroke", "#fff");
    }
  }

  // listen for Escape to clear selections
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") clearSelections();
  });

  // draw state borders for crispness
  svg.append("path")
    .datum(topo.objects.states)
    .attr("d", d3.geoPath().projection(projection))
    .attr("fill","none")
    .attr("stroke","none");

  renderLegend(color, vmin, vmax);
}

function moveTooltip(event){
  const [x,y] = d3.pointer(event);
  const tt = document.getElementById("tooltip");
  const padding = 10;
  // Clamp tooltip within viewport
  const vw = window.innerWidth, vh = window.innerHeight;
  tt.style.left = Math.max(padding, Math.min(vw - padding, event.clientX)) + "px";
  tt.style.top = Math.max(padding, Math.min(vh - padding, event.clientY - 14)) + "px";
}

function renderLegend(color, min, max){
  const steps = 5;
  const domain = d3.range(steps).map(i => min + (i/(steps-1))*(max-min));
  legendEl.html("");
  domain.forEach((v,i)=>{
    const sw = document.createElement("span");
    sw.className = "sw";
    sw.style.background = color(v);
    legendEl.node().appendChild(sw);
    const label = document.createElement("span");
    label.textContent = (i===0 ? Math.round(min) : Math.round(v));
    label.style.marginRight = "8px";
    legendEl.node().appendChild(label);
  });
  const note = document.createElement("div");
  note.style.marginTop = "6px";
  note.style.opacity = ".75";
  note.textContent = "Click a state for details";
  legendEl.node().appendChild(note);
}

 // on pointer move update tooltip position if visible
 window.addEventListener("pointermove", (e) => {
   if (tooltip.style("display") !== "none") moveTooltip(e);
 });

 // toggle button logic: show combined merged shapes or individual states
 const toggleBtn = document.getElementById("toggleCombine");
 toggleBtn.addEventListener("click", () => {
   const merged = document.getElementById("merged-group");
   const states = document.getElementById("states-group");
   const isNow = merged.style.display === "none";
   merged.style.display = isNow ? "block" : "none";
   states.style.display = isNow ? "none" : "block";
   toggleBtn.textContent = isNow ? "Show individual states" : "Combine into 2 groups";
   toggleBtn.setAttribute("aria-pressed", String(isNow));
 });

draw();