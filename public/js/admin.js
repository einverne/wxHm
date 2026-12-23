// 上传前在浏览器里转成 WebP。转换失败（或浏览器不支持）就直接传原图，服务端支持 WebP / PNG / JPG
async function toWebP(file) {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0)
  // 不支持 WebP 编码的浏览器（Safari）会返回 PNG
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.8))
  return blob && new File([blob], 'qr', { type: blob.type })
}

const uploadForm = document.getElementById('uploadForm')
uploadForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const button = uploadForm.querySelector('button')
  button.disabled = true
  button.textContent = '上传中…'
  try {
    const input = uploadForm.elements.file
    const converted = await toWebP(input.files[0])
    if (converted) {
      const transfer = new DataTransfer()
      transfer.items.add(converted)
      input.files = transfer.files
    }
  } catch (err) {
    console.warn('转换 WebP 失败，上传原图', err)
  }
  uploadForm.submit()
})

document.querySelectorAll('form[data-action]').forEach((form) => {
  form.addEventListener('submit', (event) => {
    if (form.dataset.action === 'delete') {
      if (!confirm(`确定删除群组 '${form.elements.name.value}' 吗？`)) event.preventDefault()
      return
    }
    const name = prompt('新名字:', form.elements.old_name.value)
    if (name?.trim()) form.elements.new_name.value = name
    else event.preventDefault()
  })
})
