namespace demo.stations;
using { Currency } from '@sap/cds/common';

/* Weather stations */
@title: 'Weather stations'
entity Stations : managed {
  key ID     : String(10);
  @title: 'Name'
  name       : String(100);
  elevation  : Integer @Measures.Unit: 'm' @title: 'Elevation';
  temp       : Decimal(4,1) @(title: 'Mean temperature', Measures.Unit: 'Cel');
  wind       : Double @Measures.Unit: 'km/h'; // mean wind
  price      : Decimal @Measures.Unit: currency_code;
  opened     : Date;
  network    : Association to Networks;
  tags       : many String;
}
entity Networks { key code : String; }
annotate Stations with @description: 'Synthetic stations' {
  wind @title: 'Mean wind';
  opened @Core.Description: 'First day of data';
}
