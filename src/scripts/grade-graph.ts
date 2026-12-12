// Grade graph (Chart.js v2, loaded globally via Layout `charts`).
declare const Chart: any;

const GREEN_BORDER = "rgba(29, 77, 0, 1)";
const RED = ["rgba(226, 0, 0, .7)", "rgba(196, 0, 0, 1)"];
const GRAY = ["rgba(217, 217, 217, .4)", "rgba(201, 201, 201, 1)"];

export function gradeChartConfiguration(title: string) {
  return {
    type: "bar",
    data: {
      labels: ["A", "B", "C", "D", "F", "W", "other"],
      datasets: [
        { label: "-", data: [], backgroundColor: Array(4).fill("rgba(58, 215, 65, .4)"), borderColor: Array(4).fill(GREEN_BORDER), borderWidth: 2 },
        {
          label: "",
          data: [],
          backgroundColor: [...Array(4).fill("rgba(25, 140, 35, .5)"), RED[0], RED[0], GRAY[0]],
          borderColor: [...Array(4).fill(GREEN_BORDER), RED[1], RED[1], GRAY[1]],
          borderWidth: 2,
        },
        { label: "+", data: [], backgroundColor: Array(4).fill("rgba(6, 74, 12, .7)"), borderColor: Array(4).fill(GREEN_BORDER), borderWidth: 2 },
      ],
    },
    options: {
      title: { display: true, text: title },
      scales: {
        xAxes: [{ stacked: true }],
        yAxes: [{ stacked: true, scaleLabel: { display: true, labelString: "% of students" } }],
      },
      legend: { reverse: true },
      responsive: true,
      tooltips: {
        callbacks: {
          title: (items: any[], data: any) => items[0].xLabel + data.datasets[items[0].datasetIndex].label,
        },
      },
      animation: { duration: 0 },
    },
  };
}

export type GradeData = {
  average_gpa: number | null;
  num_students: number | null;
  data_plus: number[];
  data_flat: number[];
  data_minus: number[];
};
type Pair = { no_pf: GradeData; pf: GradeData };

/** Wire up a <grade-graph> rendered by GradeGraph.astro. */
export function initGradeGraph(root: HTMLElement): void {
  const data = JSON.parse(root.querySelector<HTMLScriptElement>("script[type='application/json']")!.textContent!) as
    | Pair
    | Record<string, Pair>;
  const pfBox = root.querySelector<HTMLInputElement>("[data-pf]")!;
  const courseSelect = root.querySelector<HTMLSelectElement>("[data-course]");
  const gpaText = root.querySelector<HTMLElement>("[data-gpa]")!;
  const chart = new Chart(root.querySelector("canvas")!.getContext("2d"), gradeChartConfiguration(root.dataset.title!));

  // On narrow screens, a 1:1 aspect ratio gives a taller, more legible graph.
  if (root.dataset.mobileSquare !== undefined && window.innerWidth <= 800) {
    chart.aspectRatio = 1;
    chart.resize();
  }

  const update = () => {
    const pair: Pair = "All courses" in data ? (data as Record<string, Pair>)[courseSelect?.value || "All courses"] : (data as Pair);
    const d = pair[pfBox.checked ? "pf" : "no_pf"];
    const gpa = d.average_gpa ?? 0;
    const students = d.num_students ?? 0;
    gpaText.textContent = `Average GPA of ${gpa.toFixed(2)} between ${students.toLocaleString()} students*`;
    chart.data.datasets[0].data = d.data_minus;
    chart.data.datasets[1].data = d.data_flat;
    chart.data.datasets[2].data = d.data_plus;
    chart.update();
  };

  pfBox.addEventListener("change", update);
  courseSelect?.addEventListener("change", update);
  update();
}
