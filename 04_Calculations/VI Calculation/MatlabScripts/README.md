&#x20;\*  To Generate the images that were in the folder ../Matlab\_Output\_images, Run MATLAB Unified.m



This file takes in the output of the Analog Front End, exported from LTspice. The simulations were done on various test inputs to simulate real world scenarios. A fast rising **PULSE** wave, a ramp.





&#x20;\*  For all the matlab calculations run runall.m the output images will be generated in a folder results. they have been moved to  ../Matlab\_Output\_images.



DAQ sensing chain - calculation sources (MATLAB R2019b or newer; also runs in GNU Octave 8)

=========================================================================================

Run run\_all.m, or any script on its own. Each script prints its equations with the numbers

filled in, and saves its plots as PNG files in results/.



daq\_design\_values.m    every value used: circuit values from the final schematic \[SCH],

&#x20;                      data-sheet values \[DS], team LTspice results \[LTS], definitions \[DEF]

s1\_transfer\_bandwidth  current and voltage transfer functions solved from the circuit (nodal

&#x20;                      analysis): gain, poles, -3 dB, droop at 200 kHz, attenuation at 1.8 MHz,

&#x20;                      voltage-channel offset mapping, full-scale and usable range, 1 LSB

s2\_noise\_enob\_stages   front-end noise of every resistor and of the FDA (hand model), aliasing

&#x20;                      of noise above 1 MHz, noise built up stage by stage with SNR, SINAD and

&#x20;                      ENOB after each stage, raw stream vs after the MCU's 200 kHz filter

s3\_enob\_vs\_frequency   SNR and ENOB from 1 kHz to 200 kHz (filter droop + clock jitter)

s4\_iterations          the four front-end variants: noise, SNR, ENOB and shunt loss side by side

s5\_power\_budget        power from USB 5 V: loads, LDO losses, isolated converter, isolators

s6\_shunt\_thermal       shunt power, heatsink temperature, maximum current, pulse energy and the

&#x20;                      temperature-coefficient error with and without the TMP05 correction



Helpers: fe\_current.m, fe\_voltage.m (nodal circuit models), frontend\_noise.m, enob\_calc.m,

mna\_stamp.m, extra\_columns.m, rule.m, save\_fig.m, tern.m



Optional: put your LTspice .noise exports in data/ as noise\_current.txt and noise\_voltage.txt

(File > Export data as text: frequency and V(onoise), 10 Hz to 50 MHz). s2 then integrates

them directly instead of using the stored LTspice numbers.



Values marked \[ASM] in s6 (enclosure air 40 C, thermal pad 0.5 K/W) are assumptions:

replace them with your measured or chosen values.

