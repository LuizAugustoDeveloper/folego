param([string]$Entrada, [string]$Saida)
# Abre num Excel separado e invisível e salva de novo: o arquivo final fica escrito pelo Excel (com fórmulas calculadas).
$ErrorActionPreference = 'Stop'
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
try {
  $livro = $excel.Workbooks.Open($Entrada)
  $livro.Application.Calculate()
  $livro.SaveAs($Saida, 51)
  $livro.Close($false)
} finally {
  $excel.Quit()
  [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel)
}
