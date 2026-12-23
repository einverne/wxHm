const stats = JSON.parse(document.getElementById('data').textContent)

document.querySelectorAll('.card').forEach((card, index) => {
  const { trend, pie } = stats[index]
  const trendChart = echarts.init(card.querySelector('.trend-box'))
  trendChart.setOption({
    tooltip: { trigger: 'axis' },
    legend: { data: ['PV', 'UV'], bottom: 0 },
    xAxis: { type: 'category', data: trend.map((i) => i.date.slice(5)) },
    yAxis: { type: 'value', minInterval: 1 },
    series: [
      { name: 'PV', type: 'line', smooth: true, areaStyle: { opacity: 0.1 }, data: trend.map((i) => i.pv), itemStyle: { color: '#1890ff' } },
      { name: 'UV', type: 'line', smooth: true, data: trend.map((i) => i.uv), itemStyle: { color: '#07c160' } },
    ],
  })
  const pieChart = echarts.init(card.querySelector('.pie-box'))
  pieChart.setOption({
    title: { text: '今日设备分布', left: 'center', textStyle: { fontSize: 13, color: '#999' } },
    tooltip: { trigger: 'item' },
    series: [{ type: 'pie', radius: ['40%', '70%'], data: pie.length ? pie : [{ name: '无数据', value: 0 }], itemStyle: { borderRadius: 5 } }],
  })
  window.addEventListener('resize', () => {
    trendChart.resize()
    pieChart.resize()
  })
})
