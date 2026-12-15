"use client";

import { useState } from "react";
import { Search, Eye, Download, FileText, BookOpen } from "lucide-react";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;

const SYLLABUS_LIST = [
  { name: "Use of English", file: "use-of-english.pdf", color: "bg-blue-600" },
  { name: "Mathematics", file: "mathematics.pdf", color: "bg-emerald-600" },
  { name: "Physics", file: "physics.pdf", color: "bg-violet-600" },
  { name: "Chemistry", file: "chemistry.pdf", color: "bg-rose-600" },
  { name: "Biology", file: "biology.pdf", color: "bg-green-600" },
  { name: "Economics", file: "economics.pdf", color: "bg-amber-600" },
  { name: "Government", file: "government.pdf", color: "bg-indigo-600" },
  { name: "Literature in English", file: "literature-in-english.pdf", color: "bg-pink-600" },
  { name: "Commerce", file: "commerce.pdf", color: "bg-cyan-600" },
  { name: "Principles of Accounts", file: "principles-of-accounts.pdf", color: "bg-orange-600" },
  { name: "Geography", file: "geography.pdf", color: "bg-teal-600" },
  { name: "Christian Religious Studies", file: "christian-religious-studies.pdf", color: "bg-purple-600" },
  { name: "Islamic Studies", file: "islamic-studies.pdf", color: "bg-lime-600" },
];

export default function SyllabusPage() {
  const [search, setSearch] = useState("");

  const filtered = SYLLABUS_LIST.filter((s) =>
    s.name.toLowerCase().includes(search.toLowerCase())
  );

  const getUrl = (file: string) =>
    `${SUPABASE_URL}/storage/v1/object/public/syllabus/${file}`;

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-8">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="flex justify-center mb-3">
            <div className="bg-blue-600 p-3 rounded-full">
              <BookOpen className="w-7 h-7 text-white" />
            </div>
          </div>
          <h1 className="text-2xl md:text-4xl font-bold text-gray-900">
            JAMB Syllabus
          </h1>
          <p className="text-gray-600 mt-2 text-sm md:text-base">
            Official syllabus from JAMB IBASS Portal. Download and study the exact topics JAMB will set questions from.
          </p>
          <p className="text-xs text-gray-400 mt-1">Source: ibass.jamb.gov.ng/e-syllabus</p>
        </div>

        {/* Search */}
        <div className="relative max-w-md mx-auto mb-8">
          <Search className="absolute left-3 top-3 w-5 h-5 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search subject e.g. Physics..."
            className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {/* Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((subject) => (
            <div
              key={subject.file}
              className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 flex flex-col"
            >
              <div className="flex items-start gap-3 mb-4">
                <div className={`${subject.color} p-2.5 rounded-xl shrink-0`}>
                  <FileText className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h3 className="font-bold text-gray-900 leading-tight">{subject.name}</h3>
                  <p className="text-xs text-gray-500 mt-1">Official JAMB Syllabus • PDF</p>
                </div>
              </div>

              <div className="flex gap-2 mt-auto">
                <a
                  href={getUrl(subject.file)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 flex items-center justify-center gap-1.5 bg-blue-600 text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-blue-700"
                >
                  <Eye className="w-4 h-4" /> View
                </a>
                <a
                  href={getUrl(subject.file)}
                  download
                  className="flex-1 flex items-center justify-center gap-1.5 bg-gray-100 text-gray-800 py-2.5 rounded-xl text-sm font-semibold hover:bg-gray-200"
                >
                  <Download className="w-4 h-4" /> Download
                </a>
              </div>
            </div>
          ))}
        </div>

        {filtered.length === 0 && (
          <p className="text-center text-gray-500 mt-10">No subject found for "{search}"</p>
        )}
      </div>
    </div>
  );

}