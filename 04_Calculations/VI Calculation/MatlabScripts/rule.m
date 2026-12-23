function rule(title_text)
%RULE  Print a section header in the command window.
fprintf('\n%s\n%s\n', title_text, repmat('-', 1, max(20, numel(title_text))));
end
