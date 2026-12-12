import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'

export function downloadInactiveStudentsPdf(students) {
  const doc = new jsPDF({ format: 'letter' })
  const body = students.map((student, index) => [
    String(index + 1),
    student.nombre_completo?.trim() || student.nombre?.trim() || 'Sin nombre registrado',
    student.instrumento_principal?.trim() || student.instrumento?.trim() || 'Sin registro',
  ])

  autoTable(doc, {
    head: [['N.º', 'Nombre completo', 'Instrumento']],
    body,
    margin: { top: 24, bottom: 17 },
    rowPageBreak: 'avoid',
    styles: { fontSize: 10, cellPadding: 2, textColor: 30 },
    headStyles: { fillColor: [35, 58, 83], textColor: 255 },
    columnStyles: { 0: { cellWidth: 16, halign: 'center' }, 2: { cellWidth: 54 } },
    didDrawPage({ pageNumber }) {
      doc.setTextColor(30)
      doc.setFontSize(15)
      doc.text('Alumnos inactivos', 14, 16)
      doc.setFontSize(9)
      doc.text('Página ' + pageNumber, 14, doc.internal.pageSize.getHeight() - 9)
    },
  })
  doc.save('alumnos-inactivos.pdf')
}
