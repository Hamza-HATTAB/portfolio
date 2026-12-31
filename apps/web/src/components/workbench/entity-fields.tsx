export function EntityFields({ timeZone = false, codeLabel = "Code", codeName = "code", codeLength = 80 }: {
  timeZone?: boolean; codeLabel?: string; codeName?: string; codeLength?: number
}) {
  return <>
    <label>Nom <input name="name" placeholder="Ex. : Lyon Presqu’île" required maxLength={200} /></label>
    <label>{codeLabel} <input name={codeName} placeholder="Ex. : A04" required maxLength={codeLength} /></label>
    {timeZone && <label>Fuseau horaire IANA <input name="timeZone" placeholder="Ex. : Europe/Paris" required maxLength={120} defaultValue="Europe/Paris" /></label>}
  </>
}
