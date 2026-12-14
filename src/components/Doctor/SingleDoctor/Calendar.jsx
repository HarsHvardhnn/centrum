import React, { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const Calendar = ({ viewMode = "week", selectedDate: chosen, onDateSelect }) => {
  const [currentDate, setCurrentDate] = useState(() => (chosen ? new Date(chosen) : new Date()));

  const changeDate = (direction) => {
    let newDate;
    if (viewMode === "month") {
      newDate = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth() + direction,
        1
      );
      setCurrentDate(newDate);
    } else if (viewMode === "week") {
      newDate = new Date(currentDate);
      newDate.setDate(newDate.getDate() + direction * 7);
      setCurrentDate(newDate);
    }
  };

  const generateMonthDays = () => {
    const totalDays = new Date(
      currentDate.getFullYear(),
      currentDate.getMonth() + 1,
      0
    ).getDate();
    return Array.from({ length: totalDays }, (_, i) => i + 1);
  };

  const generateWeekDays = () => {
    const dateCopy = new Date(currentDate);
    const startOfWeek = new Date(
      dateCopy.setDate(dateCopy.getDate() - dateCopy.getDay())
    );
    return Array.from({ length: 7 }, (_, i) => {
      const day = new Date(
        startOfWeek.getFullYear(),
        startOfWeek.getMonth(),
        startOfWeek.getDate() + i
      );
      return day;
    });
  };

  const daysToDisplay =
    viewMode === "month"
      ? generateMonthDays()
      : generateWeekDays().map((date) => date.getDate());

  // The highlight is the day the page is showing (also one restored from the last visit), only in its own month.
  const chosenDay = chosen ? new Date(chosen) : new Date();
  const selectedDay = viewMode !== "month" || (chosenDay.getMonth() === currentDate.getMonth() && chosenDay.getFullYear() === currentDate.getFullYear()) ? chosenDay.getDate() : null;

  const handleDateSelect = (day) => {
    let selectedDate;
    if (viewMode === "month") {
      selectedDate = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth(),
        day
      );
    } else {
      selectedDate = generateWeekDays().find((date) => date.getDate() === day);
    }

    if (onDateSelect && selectedDate) {
      //("Wybrana data:", selectedDate);
      onDateSelect(selectedDate);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center w-full bg-gradient-to-b from-[#CCD0F86B] to-white rounded-xl px-2 py-3 shadow-sm border-[0.85px] border-[#D9EEEE]">
      <div className="text-gray-700 items-center justify-start px-4 text-md flex w-full font-bold">
        {viewMode === "month"
          ? currentDate.toLocaleString("pl-PL", { month: "long" })
          : `Tydzień ${new Date(currentDate).toLocaleString("pl-PL", {
              month: "long",
              day: "numeric",
            })}`}
      </div>

      <div className="relative flex items-center w-full">
        <button
          onClick={() => changeDate(-1)}
          className="absolute left-2 bg-primary-light p-[6px] rounded-full shadow-md hover:bg-primary flex items-center justify-center"
        >
          <ChevronLeft size={16} className="text-white" />
        </button>

        <div className="flex justify-evenly w-full items-center mx-8 overflow-x-auto whitespace-nowrap">
          {daysToDisplay.map((day, index) => {
            const dayOfWeek =
              viewMode === "month"
                ? new Date(
                    currentDate.getFullYear(),
                    currentDate.getMonth(),
                    day
                  ).getDay()
                : generateWeekDays()[index].getDay();

            const weekdayName = [
              "Ndz",
              "Pon",
              "Wt",
              "Śr",
              "Czw",
              "Pt",
              "Sob",
            ][dayOfWeek];

            return (
              <div
                key={`day-${day}`}
                className={`flex flex-col items-center justify-evenly cursor-pointer ${
                  day === selectedDay
                    ? "bg-[#7dd3c8] text-white border rounded-lg px-3 py-2"
                    : "text-gray-700 hover:bg-gray-200"
                }`}
                onClick={() => handleDateSelect(day)}
              >
                <div
                  className={`text-[12px] mb-[2px] ${
                    day === selectedDay ? "text-white" : "text-gray-500"
                  }`}
                >
                  {weekdayName}
                </div>
                <div className="w-5 h-5 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-[15px] sm:text-s">
                  {day}
                </div>
              </div>
            );
          })}
        </div>

        <button
          onClick={() => changeDate(1)}
          className="absolute right-2 bg-primary-light p-[6px] rounded-full shadow-md hover:bg-primary flex items-center justify-center"
        >
          <ChevronRight size={16} className="text-white" />
        </button>
      </div>
    </div>
  );
};

export default Calendar;
