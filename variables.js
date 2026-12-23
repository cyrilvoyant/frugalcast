/* Descriptive metadata only. Never converts values or infers NetCDF units from a name.
   NetCDF units come from attrs.units; known UCI fields follow the cited dataset documentation. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.FrugalCastVariables=api;})(typeof self!=='undefined'?self:globalThis,function(){
  'use strict';
  const missing='not supplied in the file';
  function unitText(value){
    const u=String(value??'').trim();if(!u||/^(not specified|source units|unit not provided)$/i.test(u))return missing;
    if(/^W\s*(m\s*(?:\^?[-−]2|⁻²)|\/\s*m(?:\^?2|²))$/i.test(u))return 'W/m² (watts per square metre)';
    if(u==='K')return 'K (kelvins)';if(u==='Pa')return 'Pa (pascals)';if(u==='W')return 'W (watts)';if(u==='MW')return 'MW (megawatts)';
    if(/^(degC|degrees?_Celsius|Celsius|°C)$/.test(u))return '°C (degrees Celsius)';
    if(u==='kW')return 'kW (kilowatts)';if(u==='kWh')return 'kWh (kilowatt-hours)';
    if(/^(m\s*s\s*\^?[-−]1|m\/s)$/.test(u))return 'm/s (metres per second)';
    if(u==='1')return 'dimensionless (no physical unit)';return u;
  }
  const aliases={
    ghi:['Global horizontal solar radiation','Direct and diffuse solar radiation received on a horizontal surface. The file unit determines whether the values describe power or accumulated energy.'],
    dhi:['Diffuse horizontal solar radiation','Solar radiation received from the sky after scattering, on a horizontal surface. The file unit determines whether the values describe power or accumulated energy.'],
    dni:['Direct normal solar radiation','Direct-beam solar radiation on a surface perpendicular to the sun rays. The file unit determines whether the values describe power or accumulated energy.'],
    bni:['Direct normal solar radiation','Direct-beam solar radiation on a surface perpendicular to the sun rays. The file unit determines whether the values describe power or accumulated energy.'],
    gti:['Solar radiation on a tilted surface','Solar radiation received on the tilted plane. The file unit determines whether the values describe power or accumulated energy.'],
    poa:['Solar radiation on the panel plane','Solar radiation received on the panel plane. The file unit determines whether the values describe power or accumulated energy.'],
    t2:['Air temperature at 2 m','Air temperature measured two metres above the ground.'],
    ws:['Wind speed','Speed of the air at the measurement height stated by the source.'],
    windspeed:['Wind speed','The unit and scaling are those supplied by the source.'],
    wind_speed:['Wind speed','The unit and scaling are those supplied by the source.'],
    rh:['Relative humidity','Moisture in the air relative to saturation; read the source unit before interpreting the numbers.']
  };
  const bike={
    instant:['Record number','index','Identifier of the row, not a measured physical quantity.'],
    season:['Season','category code (1–4)','1 = winter, 2 = spring, 3 = summer, 4 = autumn.'],
    yr:['Year','category code (0 or 1)','0 = 2011; 1 = 2012.'],
    mnth:['Month','month number (1–12)','Calendar month of the observation.'],
    holiday:['Public holiday','indicator (0 or 1)','1 marks a public holiday.'],
    weekday:['Day of the week','weekday code','Calendar code supplied by the dataset.'],
    workingday:['Working day','indicator (0 or 1)','1 means neither a weekend nor a public holiday.'],
    weathersit:['Weather situation','category code (1–4)','Weather category, from clear conditions to heavy precipitation.'],
    temp:['Air temperature','normalized (no unit)','Rescaled temperature supplied by UCI. These numbers are not directly degrees Celsius; values are kept as published.'],
    atemp:['Feels-like temperature','normalized (no unit)','Rescaled apparent temperature supplied by UCI. These numbers are not directly degrees Celsius; values are kept as published.'],
    hum:['Relative humidity','fraction (0–1)','The source divides humidity percentages by 100: 0.60 means 60%.'],
    windspeed:['Wind speed','normalized (no unit)','The source divides wind speed by 67. These values are not directly m/s or km/h; values are kept as published.'],
    casual:['Bike rentals by casual users','rentals per day','Number of daily rentals by users without a registration.'],
    registered:['Bike rentals by registered users','rentals per day','Number of daily rentals by registered users.'],
    cnt:['Total bike rentals','rentals per day','Total daily rentals: casual plus registered users.']
  };
  function csvField(name,sourceId){
    const b=sourceId==='uci-bike-day'?bike[name]:null;
    return b?{name,label:`${b[0]} [${name}]`,unit:b[1],unitLabel:b[1],description:b[2]}
      :{name,label:name,unit:null,unitLabel:missing,description:'The CSV does not supply unit metadata. Check the producer documentation before interpreting the scale.'};
  }
  function netcdfField(name,{units,longName,standardName}={}){
    const key=String(name).split('/').pop().toLowerCase(),a=aliases[key]||(standardName==='wind_speed'?aliases.ws:null);
    const label=a?`${a[0]} [${name}]`:(longName&&longName!==name?`${longName} [${name}]`:name);
    let description=a?.[1]||'';
    if(String(units??'').trim()==='K')description+=(description?' ':'')+'273.15 K equals 0 °C. The series stays in kelvins.';
    return {name,label,unit:units==null?null:String(units),unitLabel:unitText(units),description};
  }
  const presets={
    'quetta-ghi':['Global horizontal solar irradiance','W/m²','Incoming solar power per square metre on a horizontal surface.'],
    ghi:['Global horizontal solar irradiance','W/m²','Incoming solar power per square metre on a horizontal surface.'],
    gti:['Solar irradiance on a tilted surface','W/m²','Solar power received per square metre of the tilted plane.'],
    dkasc:['PV electrical power','W (AC)','Electrical output in watts, on the alternating-current side; 1,000 W = 1 kW.'],
    'quetta-t2':['Air temperature at 2 m','K (kelvins)','273.15 K equals 0 °C. Values are used in their source unit, kelvins.'],
    bike:['Total bike rentals','rentals per day','Daily total of casual and registered rentals.'],
    bidmc:['Respiration signal amplitude','recorded signal scale (0–1)','Impedance pneumography signal as published; this is not breaths per minute and is not a clinical tool.'],
    'covid-idf':['New hospital admissions','admissions per day','Daily new COVID-19 admissions summed over the eight Île-de-France departments.'],
    'deaths-ew':['Registered deaths','deaths per week','Weekly number of registered deaths, all causes and all ages.'],
    'retail-uk':['Retail sales value index','index points (source scale)','A value index of sales, not an amount in pounds. The source reference scale is retained.'],
    'cpi-us':['Consumer price index','index points (1982–84 = 100)','Price index supplied by the U.S. Bureau of Labor Statistics.'],
    'ip-us':['Industrial production index','index points (2022 = 100)','Production index supplied by the Federal Reserve.'],
    'online-retail':['Net sales','GBP per recorded trading day','Sales less cancellations, in pounds sterling; horizons count recorded trading days.'],
    'homes-mean':['Household electricity use','kW per home','Average power used by 276 homes, their hot water included. Rooftop PV production is not subtracted.'],
    'home-one':['Household electricity use','kW','Average power used by one home, its hot water included. Rooftop PV production is not subtracted.'],
    edf:['Electricity generation','MW (megawatts)','Power produced in Corsica. One megawatt equals one million watts; this is not an energy total in MWh.'],
    sunspots:['Sunspot number','dimensionless index','Monthly mean of the international sunspot number supplied by WDC-SILSO.'],
    eurusd:['Euro exchange rate','USD per EUR','U.S. dollars for one euro; one value per publication day.'],
    us10y:['U.S. 10-year Treasury yield','% per year','Yield in percentage points as published, not a decimal fraction; one value per publication day.']
  };
  function preset(key){const a=presets[key==='ghi-annual'?'ghi':key];return a?{name:key,label:a[0],unit:a[1],unitLabel:a[1],description:a[2],kind:'preset'}:null;}
  function sourceInfo(s){
    if(!s||!(s.variable||s.name&&s.label))return null;
    const name=String(s.variable||s.name),raw=s.unit;
    return {name,label:String(s.variableLabel||s.label||name),unit:raw??null,
      unitLabel:/NetCDF/i.test(s.format||'')?unitText(raw):String(s.unitLabel||unitText(raw)),
      description:String(s.description||''),kind:s.kind||'import'};
  }
  return Object.freeze({unitText,csvField,netcdfField,preset,sourceInfo});
});
