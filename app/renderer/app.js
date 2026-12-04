// The page: for now, whether the hub answers and how many sessions it knows.
const status = document.getElementById('status')
const sessions = await window.mastermind.sessions()
status.textContent = sessions === null ? 'El hub no responde' : `Sesiones: ${sessions.length}`
