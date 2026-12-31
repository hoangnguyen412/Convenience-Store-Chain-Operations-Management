import { useEffect, useRef } from 'react';
import {
  Chart,
  LineElement,
  LineController,
  PointElement,
  BarElement,
  BarController,
  CategoryScale,
  LinearScale,
  Filler,
  Tooltip,
} from 'chart.js';
Chart.register(
  LineElement,
  LineController,
  PointElement,
  BarElement,
  BarController,
  CategoryScale,
  LinearScale,
  Filler,
  Tooltip,
);

export default function RevenueChart({ rows, byBranch = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const gradient = canvas.getContext('2d').createLinearGradient(0, 0, 0, 260);
    gradient.addColorStop(0, 'rgba(46,134,91,.22)');
    gradient.addColorStop(1, 'rgba(46,134,91,0)');
    const chart = new Chart(canvas, {
      type: byBranch ? 'bar' : 'line',
      data: {
        labels: rows.map((row) => row.store_name || row.date.slice(5) || row.date),
        datasets: [
          {
            data: rows.map((row) => row.revenue),
            borderColor: '#16714e',
            borderWidth: byBranch ? 0 : 2.5,
            backgroundColor: byBranch ? '#367955' : gradient,
            pointBackgroundColor: '#fff',
            pointRadius: 4,
            pointHoverRadius: 6,
            borderRadius: 5,
            fill: !byBranch,
            tension: 0.26,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (ctx) => ctx.parsed.y.toLocaleString('vi-VN') + ' ₫' } },
        },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { maxRotation: 0, color: '#646e66' },
          },
          y: {
            beginAtZero: true,
            border: { display: false },
            grid: { color: '#e9ebe5' },
            ticks: {
              maxTicksLimit: 6,
              color: '#646e66',
              callback: (v) => new Intl.NumberFormat('en', { notation: 'compact' }).format(v),
            },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [rows, byBranch]);
  return (
    <div className="chart-area">
      <canvas ref={ref} aria-label="Revenue in VND" role="img" />
    </div>
  );
}
