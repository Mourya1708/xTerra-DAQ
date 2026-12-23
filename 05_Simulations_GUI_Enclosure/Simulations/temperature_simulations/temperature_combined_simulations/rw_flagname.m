function s = rw_flagname(c)
names = {'OK', 'RERANGE', 'OPEN retry', 'SHORT retry', 'OPEN', 'SHORT', 'SAT'};
s = names{c + 1};
end
