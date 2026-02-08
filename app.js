import * as d3 from "d3";
import { feature, merge as topoMerge } from "topojson-client";
import { stateValues } from "./stateData.js";

const svg = d3.select("#map");
const tooltip = d3.select("#tooltip");
const legendEl = d3.select("#legend");
const width = 975, height = 610;

async function draw() {
  // load topology for US states
  const topo = await fetch("https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json").then(r=>r.json());
  const states = feature(topo, topo.objects.states);

  // derive data range
  const values = Object.values(stateValues).map(d=>d.value);
  const vmin = d3.min(values), vmax = d3.max(values);

  const color = d3.scaleSequential(d3.interpolateYlOrRd).domain([vmin, vmax]);

  // projection & path (scale to viewBox)
  const projection = d3.geoAlbersUsa().scale(1280).translate([487.5, 305]);
  const path = d3.geoPath().projection(projection);

  svg.selectAll("*").remove();

  // individual state paths
  const stateGroup = svg.append("g").attr("id","states-group");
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
      alert(`${name}\nValue: ${info ? info.value : "No data"}`);
    });

  // prepare combined groups (two groups split by median)
  const allValues = Object.values(stateValues).map(d=>d.value).filter(v=>v!=null);
  const median = d3.median(allValues);
  const geometries = topo.objects.states.geometries;
  // map id -> geometry
  const geomById = new Map(geometries.map(g => [g.id.toString().padStart(2,"0"), g]));
  const groupA = [], groupB = [];
  for(const key of Object.keys(stateValues)){
    const g = geomById.get(key);
    if(!g) continue;
    const val = stateValues[key].value;
    if(val >= median) groupA.push(g); else groupB.push(g);
  }
  const mergedGroup = [];
  if(groupA.length) mergedGroup.push(topoMerge(topo, groupA));
  if(groupB.length) mergedGroup.push(topoMerge(topo, groupB));

  // draw merged shapes (initially hidden)
  const mergedGroupEl = svg.append("g").attr("id","merged-group").style("display","none");
  mergedGroupEl.selectAll("path")
    .data(mergedGroup)
    .join("path")
    .attr("class","merged")
    .attr("d", path)
    .attr("fill", (d,i)=> {
      // assign color by average of group
      const ids = (i===0 ? groupA : groupB).map(g=>g.id.toString().padStart(2,"0"));
      const avg = ids.reduce((s,id)=> s + (stateValues[id] ? stateValues[id].value : 0),0) / ids.length;
      return color(avg);
    })
    .on("pointerenter pointermove", (event, d) => {
      // aggregate info for tooltip
      const idx = mergedGroup.indexOf(d);
      const ids = (idx===0 ? groupA : groupB).map(g=>g.id.toString().padStart(2,"0"));
      const names = ids.map(id => stateValues[id] ? stateValues[id].name : id).join(", ");
      const avg = Math.round(ids.reduce((s,id)=> s + (stateValues[id] ? stateValues[id].value : 0),0) / ids.length);
      tooltip.style("display", "block").html(`<strong>Group ${idx+1}</strong><div style="opacity:.9">Avg: ${avg}</div><div style="opacity:.8;font-size:12px">${names}</div>`);
      moveTooltip(event);
      d3.select(event.currentTarget).raise().attr("stroke-width",2);
    })
    .on("pointerleave", (event) => {
      tooltip.style("display","none");
      d3.select(event.currentTarget).attr("stroke-width",1.2);
    })
    .on("click", (event, d) => {
      const idx = mergedGroup.indexOf(d);
      const ids = (idx===0 ? groupA : groupB).map(g=>g.id.toString().padStart(2,"0"));
      const names = ids.map(id => stateValues[id] ? stateValues[id].name : id).join(", ");
      alert(`Group ${idx+1}\nStates: ${names}`);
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