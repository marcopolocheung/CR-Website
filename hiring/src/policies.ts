// DRAFT: this text is a draft until Stef approves both languages. Do not collect real signatures before then.
// Source: public/internal/forms/new-hire.pdf (pages 5, 6, 8 and 9). Only spelling and grammar were corrected; the rules are unchanged.
// Left out: the manager signature line (rules), and the employer signature and two witness lines (cashier).
// Change POLICY_VERSION with every wording change, so nobody signs text they did not see.
import type { HireInput, Lang, Page, PolicyText } from './contract'

export const POLICY_VERSION = '2026-12-29-draft'

/** {name}, {shirts} and similar are filled by fillPolicy; {other|None} uses the text after the bar when the value is empty. */
export const POLICIES: Record<Lang, Record<Page, PolicyText>> = {
  en: {
    rules: {
      title: 'Employee Awareness: Rules and Regulations, Time Clock Procedures',
      blocks: [
        { type: 'h', text: 'Purpose' },
        { type: 'p', text: 'A. To define the rights of employees rather than restrict them. An informed employee will be more satisfied on the job and contribute.' },
        { type: 'p', text: 'B. In order to be absolutely fair, the employee will read these IMPORTANT rules and the CORRECTIVE ACTION that normally will be taken for violation of each at the time of hire and review every six months.' },
        { type: 'table', head: ['Rules and regulations', 'Corrective action'], rows: [
          ['1. Inefficiency or lack of application of effort to properly perform job assigned.', 'Corrective counsel or dismissal'],
          ['2. Committing acts that affect the safety of other employees and/or company equipment.', 'Corrective counsel or dismissal'],
          ['3. Reporting for work in improper uniform. Must wear prescribed clean uniform and must be ready for work at the time scheduled, to include clean shave, polished shoes and proper haircut.', 'Send home to change to proper uniform and must return to work within one hour. Counsel 3 times in 60 days, dismissal.'],
          ['4. Punching the time card of another employee or altering the time card.', 'Immediate dismissal'],
          ['5. Late for work without prior notice or acceptable excuse.', 'Corrective counsel'],
          ['6. Absent from work without prior notice or acceptable excuse.', 'Corrective counsel or dismissal'],
          ['7. Leaving assigned work station without permission or idling on the job.', 'Corrective counsel'],
          ['8. Reporting for work in an intoxicated condition, in possession of intoxicants on company property or odor of intoxicants on person.', 'Corrective counsel; 2nd offense, dismissal'],
          ['9. Abusive language or disrespect to customer.', 'Corrective counsel or dismissal'],
          ['10. Disorderly conduct in the store or on company property.', 'Corrective counsel or dismissal'],
          ['11. Immoral conduct in the store or on company property.', 'Corrective counsel or dismissal'],
          ['12. Abusive language or disrespect to manager or to any employee.', 'Corrective counsel or dismissal'],
          ['13. Insubordination (refusal to perform job assigned or to follow orders of manager).', 'Corrective counsel or dismissal'],
          ['14. No smoking permitted while working in dining room or kitchen.', 'Dismissal'],
          ['15. Willful destruction of company property.', 'Dismissal'],
          ['16. Misrepresentation of physical condition or other facts on application for employment or allied forms.', 'Dismissal'],
          ['17. Dishonesty or removal of another person’s property or company property without permission.', 'Dismissal'],
          ['18. Loaning merchandise or company equipment, or selling, or taking property from the store for personal use.', 'Corrective counsel or dismissal'],
          ['19. Admitting unauthorized personnel to store.', 'Corrective counsel'],
          ['20. Cash control:', ''],
          ['20 A. Cash register drawer will be kept closed except for ringing sales transactions.', 'Corrective counsel'],
          ['20 B. Employees will work register ONLY when assigned the job as directed by the manager.', 'Corrective counsel'],
          ['20 C. Register errors (over or under ring or void) will be corrected and signed by manager only.', 'Corrective counsel'],
          ['20 D. Personal transactions (sales or making change, etc.) cannot be made by employee.', 'Corrective counsel'],
          ['20 E. Cash shortage over $2.', 'Corrective counsel or dismissal'],
          ['21. Food control:', ''],
          ['21 A. Food or merchandise WILL NOT be given away.', 'Dismissal'],
          ['21 B. Employees will pay manager for food purchased or consumed while on duty in the store.', 'Corrective counsel or dismissal'],
          ['22. Gambling, possession of firearms, or fireworks on company property.', 'Dismissal'],
          ['23. Nobody is allowed to take any food or drink without paying for it, even trash.', 'Corrective counsel or dismissal'],
        ] },
        { type: 'h', text: 'Time clock procedures' },
        { type: 'p', text: 'All employees must work according to their scheduled hours. Each week you should check the schedule to see when you are to work. You are only paid for the scheduled hours unless the manager initials.' },
        { type: 'p', text: 'At the time you clock out, you must take your receipt to the manager for them to initial. It will be logged on a timesheet for payroll to ensure the hours you work. If you are not working according to your schedule, you will be advised by the manager that you must work according to your schedule. After 5 warnings of not working according to schedule, you will be terminated.' },
        { type: 'p', text: 'If you forget to clock in or out, you must inform the manager right away so that your time will be corrected and you will be sure to be paid for these hours.' },
      ],
      agree: 'I have read the rules and regulations, the corrective actions and the time clock procedures.',
    },
    alcohol: {
      title: 'Serving of Alcoholic Beverages',
      blocks: [
        { type: 'p', text: 'According to Texas state law, a person must be 21 years of age to consume any alcoholic beverages. A wait person must be 18 years of age to serve any alcoholic beverages.' },
        { type: 'p', text: 'Persons under the age of 18 CANNOT serve any alcoholic beverages at any time under any circumstances.' },
        { type: 'p', text: 'Persons cannot serve alcohol to any person who appears to be under the age of 30 without checking a valid, unaltered driver’s license or ID card which was issued by state government.' },
        { type: 'h', text: 'NO I.D. - NO ALCOHOL' },
        { type: 'p', text: 'Alcohol cannot be served to any person who appears intoxicated. No more than three drinks can be served to any one person in one hour.' },
        { type: 'p', text: 'If you have any doubts or questions, you must call for a manager right away.' },
        { type: 'p', text: 'All newly hired persons are required to attend the approved TABC classes for serving of alcoholic beverages. This should be done before starting work; however, if not possible, you will have 30 days to complete the class and pass the test. If you do not do so within 30 days, you will be suspended until class is complete. During these 30 days you are not allowed to serve any alcoholic beverages.' },
      ],
      agree: 'I have read and fully understand the above information.',
    },
    uniform: {
      title: 'Uniform Agreement',
      blocks: [
        { type: 'p', text: 'I, {name}, the undersigned, agree to reimburse China Rose for the loss or misuse, other than for fair wear and tear. At the time of termination with China Rose, I will return these items in usable condition as determined by management or pay the current market value for replacement.' },
        { type: 'table', head: ['Item', 'Quantity or description'], rows: [['Cook’s shirt(s)', '{shirts}'], ['Cook cap(s)', '{caps}'], ['Other', '{other|None}']] },
      ],
      agree: 'I agree to this uniform agreement.',
    },
    cashier: {
      title: 'Cashier Contract',
      blocks: [
        { type: 'p', text: 'This contract is made on the date it is signed, by and between {name}, hereinafter called the employee, and China Rose, hereinafter called the employer.' },
        { type: 'p', text: 'I, {name}, an employee of the employer, hereby understand and agree that as a cashier I am solely responsible for any shortages on my register during my employment. I further agree that said shortages will be deducted from my paycheck. I further understand that any deductions made from my paycheck are with my knowledge and will, however, not bring my hourly wages below the State and Federal minimum wage, as prescribed by law.' },
      ],
      agree: 'I understand and agree to this contract.',
    },
  },
  es: {
    rules: {
      title: 'Información para el empleado: reglas y reglamentos, procedimientos del reloj checador',
      blocks: [
        { type: 'h', text: 'Propósito' },
        { type: 'p', text: 'A. Definir los derechos de los empleados en lugar de restringirlos. Un empleado informado estará más satisfecho en el trabajo y contribuirá.' },
        { type: 'p', text: 'B. Para ser absolutamente justos, el empleado leerá estas reglas IMPORTANTES y la MEDIDA CORRECTIVA que normalmente se tomará por la infracción de cada una al momento de la contratación, y las repasará cada seis meses.' },
        { type: 'table', head: ['Reglas y reglamentos', 'Medida correctiva'], rows: [
          ['1. Ineficiencia o falta de esfuerzo para realizar correctamente el trabajo asignado.', 'Orientación correctiva o despido'],
          ['2. Cometer actos que afecten la seguridad de otros empleados y/o del equipo de la empresa.', 'Orientación correctiva o despido'],
          ['3. Presentarse a trabajar con el uniforme incorrecto. Debe usar el uniforme indicado y limpio, y debe estar listo para trabajar a la hora programada, lo que incluye estar bien afeitado, con zapatos lustrados y un corte de cabello apropiado.', 'Se le enviará a casa para ponerse el uniforme correcto y debe regresar al trabajo en menos de una hora. Orientación 3 veces en 60 días, despido.'],
          ['4. Marcar la tarjeta de tiempo de otro empleado o alterar la tarjeta de tiempo.', 'Despido inmediato'],
          ['5. Llegar tarde al trabajo sin previo aviso o excusa aceptable.', 'Orientación correctiva'],
          ['6. Faltar al trabajo sin previo aviso o excusa aceptable.', 'Orientación correctiva o despido'],
          ['7. Abandonar el puesto de trabajo asignado sin permiso o estar sin hacer nada durante el trabajo.', 'Orientación correctiva'],
          ['8. Presentarse a trabajar en estado de intoxicación, en posesión de sustancias intoxicantes en propiedad de la empresa o con olor a sustancias intoxicantes en su persona.', 'Orientación correctiva; segunda infracción, despido'],
          ['9. Lenguaje abusivo o falta de respeto a un cliente.', 'Orientación correctiva o despido'],
          ['10. Alterar el orden en la tienda o en propiedad de la empresa.', 'Orientación correctiva o despido'],
          ['11. Conducta inmoral en la tienda o en propiedad de la empresa.', 'Orientación correctiva o despido'],
          ['12. Lenguaje abusivo o falta de respeto al gerente o a cualquier empleado.', 'Orientación correctiva o despido'],
          ['13. Insubordinación (negarse a realizar el trabajo asignado o a seguir las órdenes del gerente).', 'Orientación correctiva o despido'],
          ['14. No se permite fumar mientras se trabaja en el comedor o la cocina.', 'Despido'],
          ['15. Destrucción intencional de propiedad de la empresa.', 'Despido'],
          ['16. Declaraciones falsas sobre la condición física u otros datos en la solicitud de empleo o formularios relacionados.', 'Despido'],
          ['17. Deshonestidad o llevarse propiedad de otra persona o de la empresa sin permiso.', 'Despido'],
          ['18. Prestar mercancía o equipo de la empresa, o vender o tomar propiedad de la tienda para uso personal.', 'Orientación correctiva o despido'],
          ['19. Dejar entrar a la tienda a personal no autorizado.', 'Orientación correctiva'],
          ['20. Control de efectivo:', ''],
          ['20 A. El cajón de la caja registradora se mantendrá cerrado excepto al registrar ventas.', 'Orientación correctiva'],
          ['20 B. Los empleados trabajarán en la caja registradora SOLO cuando se les asigne esa tarea por indicación del gerente.', 'Orientación correctiva'],
          ['20 C. Los errores de la caja registradora (cobros de más o de menos, o anulaciones) serán corregidos y firmados únicamente por el gerente.', 'Orientación correctiva'],
          ['20 D. El empleado no puede hacer transacciones personales (ventas, dar cambio, etc.).', 'Orientación correctiva'],
          ['20 E. Faltante de efectivo de más de $2.', 'Orientación correctiva o despido'],
          ['21. Control de alimentos:', ''],
          ['21 A. NO SE REGALARÁN alimentos ni mercancía.', 'Despido'],
          ['21 B. Los empleados pagarán al gerente los alimentos que compren o consuman mientras estén de turno en la tienda.', 'Orientación correctiva o despido'],
          ['22. Apuestas, posesión de armas de fuego o fuegos artificiales en propiedad de la empresa.', 'Despido'],
          ['23. Nadie tiene permitido llevarse alimentos o bebidas sin pagarlos, ni siquiera la basura.', 'Orientación correctiva o despido'],
        ] },
        { type: 'h', text: 'Procedimientos del reloj checador' },
        { type: 'p', text: 'Todos los empleados deben trabajar de acuerdo con sus horas programadas. Cada semana usted debe revisar el horario para ver cuándo le toca trabajar. Solo se le pagan las horas programadas, a menos que el gerente ponga sus iniciales.' },
        { type: 'p', text: 'Al marcar su salida, debe llevar su recibo al gerente para que ponga sus iniciales. Se anotará en una hoja de horas para la nómina, para asegurar las horas que usted trabaja. Si no está trabajando de acuerdo con su horario, el gerente le avisará que debe trabajar de acuerdo con su horario. Después de 5 advertencias por no trabajar de acuerdo con el horario, será despedido.' },
        { type: 'p', text: 'Si olvida marcar su entrada o salida, debe informar al gerente de inmediato para que se corrija su tiempo y sea seguro que se le paguen esas horas.' },
      ],
      agree: 'He leído las reglas y reglamentos, las medidas correctivas y los procedimientos del reloj checador.',
    },
    alcohol: {
      title: 'Servicio de bebidas alcohólicas',
      blocks: [
        { type: 'p', text: 'Según la ley del estado de Texas, una persona debe tener 21 años de edad para consumir bebidas alcohólicas. Un mesero o una mesera debe tener 18 años de edad para servir bebidas alcohólicas.' },
        { type: 'p', text: 'Las personas menores de 18 años NO PUEDEN servir bebidas alcohólicas en ningún momento ni bajo ninguna circunstancia.' },
        { type: 'p', text: 'No se puede servir alcohol a ninguna persona que parezca menor de 30 años sin revisar una licencia de conducir o tarjeta de identificación válida y sin alteraciones, emitida por el gobierno estatal.' },
        { type: 'h', text: 'SIN IDENTIFICACIÓN, NO HAY ALCOHOL' },
        { type: 'p', text: 'No se puede servir alcohol a ninguna persona que parezca estar intoxicada. No se pueden servir más de tres bebidas a una misma persona en una hora.' },
        { type: 'p', text: 'Si tiene alguna duda o pregunta, debe llamar a un gerente de inmediato.' },
        { type: 'p', text: 'Todas las personas recién contratadas deben asistir a las clases aprobadas de TABC sobre el servicio de bebidas alcohólicas. Esto debe hacerse antes de empezar a trabajar; sin embargo, si no es posible, tendrá 30 días para completar la clase y aprobar el examen. Si no lo hace en un plazo de 30 días, será suspendido hasta que complete la clase. Durante estos 30 días no se le permite servir bebidas alcohólicas.' },
      ],
      agree: 'He leído y entiendo completamente la información anterior.',
    },
    uniform: {
      title: 'Acuerdo de uniforme',
      blocks: [
        { type: 'p', text: 'Yo, {name}, el abajo firmante, acepto reembolsar a China Rose por la pérdida o el mal uso, excepto por el desgaste normal. Al terminar mi empleo con China Rose, devolveré estos artículos en condiciones utilizables, según lo determine la gerencia, o pagaré el valor actual de mercado para reemplazarlos.' },
        { type: 'table', head: ['Artículo', 'Cantidad o descripción'], rows: [['Camisa(s) de cocinero', '{shirts}'], ['Gorra(s) de cocinero', '{caps}'], ['Otro', '{other|Ninguno}']] },
      ],
      agree: 'Acepto este acuerdo de uniforme.',
    },
    cashier: {
      title: 'Contrato de cajero',
      blocks: [
        { type: 'p', text: 'Este contrato se celebra en la fecha en que se firma, entre {name}, en adelante llamado el empleado, y China Rose, en adelante llamada el empleador.' },
        { type: 'p', text: 'Yo, {name}, empleado del empleador, por la presente entiendo y acepto que, como cajero, soy el único responsable de cualquier faltante en mi caja registradora durante mi empleo. Además, acepto que dichos faltantes se descontarán de mi cheque de pago. Además, entiendo que cualquier descuento hecho a mi cheque de pago se hace con mi conocimiento y que, sin embargo, no reducirá mi salario por hora por debajo del salario mínimo estatal y federal, según lo establece la ley.' },
      ],
      agree: 'Entiendo y acepto este contrato.',
    },
  },
}

/** Returns a copy with every placeholder filled. An unknown placeholder throws, so an unfinished contract is never shown. */
export function fillPolicy(text: PolicyText, hire: { name: string; store: string; position: string; startDate: string; payRate: string; uniform: HireInput['uniform'] }): PolicyText {
  const { uniform, ...job } = hire
  const values: Record<string, string | number> = { ...job, ...uniform }
  const fill = (value: string) => value.replace(/\{(\w+)(?:\|([^}]*))?\}/g, (_, key: string, empty = '') => {
    if (!Object.hasOwn(values, key)) throw new Error(`Unknown policy placeholder: ${key}`)
    return String(values[key]) || empty
  })
  return { title: fill(text.title), agree: fill(text.agree), blocks: text.blocks.map(block => block.type === 'table'
    ? { ...block, rows: block.rows.map(([a, b]): [string, string] => [fill(a), fill(b)]) } : { ...block, text: fill(block.text) }) }
}
