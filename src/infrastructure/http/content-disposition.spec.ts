import { describe, expect, it } from 'vitest';

import { attachmentFileNames } from './content-disposition.js';

describe('attachmentFileNames', () => {
  it.each([
    ['a quoted filename', 'attachment; filename="report.csv"', ['report.csv']],
    ['a token filename', 'attachment; filename=report.csv', ['report.csv']],
    ['any case and no space', 'ATTACHMENT;FileName=report.csv', ['report.csv']],
    [
      'spaces and tabs around separators',
      ' attachment\t ;  filename =\t"report.csv" ',
      ['report.csv'],
    ],
    ['a trailing semicolon', 'attachment; filename="report.csv";', ['report.csv']],
    ['an escaped character', 'attachment; filename="re\\port.csv"', ['report.csv']],
    ['a UTF-8 filename*', "attachment; filename*=UTF-8''r%C3%A9port.csv", ['réport.csv']],
    ['a language tag', "attachment; filename*=utf-8'fr'report.csv", ['report.csv']],
    [
      'both forms, with another parameter',
      'attachment; size=12; filename="report.csv"; filename*=UTF-8\'\'report%2Ecsv',
      ['report.csv', 'report.csv'],
    ],
    ['no file name', 'attachment', []],
  ])('reads %s', (_label, header, names) => {
    expect(attachmentFileNames(header)).toEqual(names);
  });

  it.each([
    ['an absent header', null],
    ['another disposition', 'inline; filename="report.csv"'],
    ['an unterminated quoted string', 'attachment; filename="report.csv'],
    ['a repeated parameter', 'attachment; filename=a.csv; filename=b.csv'],
    ['a parameter without a value', 'attachment; filename'],
    ['a value with a space outside quotes', 'attachment; filename=report one.csv'],
    ['another charset', "attachment; filename*=ISO-8859-1''report.csv"],
    ['an invalid percent-encoding', "attachment; filename*=UTF-8''report%E9.csv"],
    ['text after the parameters', 'attachment; filename="report.csv" extra'],
  ])('refuses %s', (_label, header) => {
    expect(attachmentFileNames(header)).toBeUndefined();
  });
});
